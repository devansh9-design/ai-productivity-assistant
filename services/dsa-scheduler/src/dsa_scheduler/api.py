"""Local HTTP adapter with student-scoped history and confirmed study proposals."""

import json
import os
from pathlib import Path
import secrets
from datetime import datetime
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import Depends, FastAPI, HTTPException, Request, Header
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .catalogue import prepare_request
from .engine import generate_plan
from .models import HealthResponse, LeetCodeRequest, PlanRequest, PlanResponse, SheetRequest, SheetSummary
from .sheets import generate_sheet_plan
from .models import AttemptRequest, StudyRequest, RecommendationRequest, RecommendationResponse, ProposalResponse
from .models import ChangeConfirmRequest, SessionChangeRequest
from .adaptive import adaptive_plan, progress, recommend
from .history import History, PostgresHistory, Conflict
from .sheets import prepare_sheet_request, skipped_not_found
from . import taxonomy as concept_taxonomy

MAX_BODY_BYTES = 1_048_576
SHEETS = ("striver-a2z", "love-babbar-450", "competitive-programming-roadmap")


class BodyLimit:
    """Bound actual received bytes, including chunked bodies, before JSON parsing."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        chunks, size = [], 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            size += len(message.get("body", b""))
            if size > MAX_BODY_BYTES:
                response = JSONResponse({"detail": "Request body exceeds 1 MiB"}, status_code=413)
                return await response(scope, receive, send)
            chunks.append(message)
            if not message.get("more_body", False):
                break
        index = 0

        async def replay():
            nonlocal index
            if index < len(chunks):
                message = chunks[index]
                index += 1
                return message
            return await receive()

        await self.app(scope, replay, send)


def open_history(db_path=None, data_root=None):
    """Postgres when DSA_DATABASE_URL is set (hosted); otherwise a local SQLite file.

    An explicit db_path always means SQLite. A hosted deployment without a
    database URL fails at startup instead of writing to a disk that resets.
    """
    url = os.environ.get("DSA_DATABASE_URL", "")
    if db_path is None and url:
        return PostgresHistory(url)
    if db_path is None and os.environ.get("VERCEL"):
        raise RuntimeError("DSA_DATABASE_URL is required when the scheduler is hosted")
    return History(db_path or Path(os.environ.get("DSA_DB_PATH", (data_root or Path(__file__).resolve().parents[2] / "data") / "runtime/history.sqlite")))


def create_app(*, data_dir: Path | None = None, api_key: str | None = None, db_path: Path | None = None,
               history=None) -> FastAPI:
    root = data_dir or Path(os.environ.get("DSA_DATA_DIR", Path(__file__).resolve().parents[2] / "data"))
    key = api_key if api_key is not None else os.environ.get("DSA_API_KEY", "")
    if key and len(key) < 32:
        raise ValueError("DSA_API_KEY must have at least 32 characters")

    def load(relative):
        return json.loads((root / relative).read_text(encoding="utf-8"))

    # Server-owned files, loaded once; clients cannot provide filesystem paths.
    catalogue, curation, taxonomy = load("leetcode-catalogue.json"), load("curation.json"), load("taxonomy.json")
    concept_taxonomy.validate(curation, taxonomy, catalogue)
    sheets = {name: load(f"sheets/{name}.json") for name in SHEETS}
    if history is None:
        history = open_history(db_path, root)
    problem_index = {p["id"]: p for p in catalogue["problems"]}
    for sheet in sheets.values():
        for p in sheet["problems"]:
            problem_index.setdefault(p["id"], p)
    quota = int(os.environ.get("DSA_REQUESTS_PER_DAY", "1000"))
    if not 1 <= quota <= 100000:
        raise ValueError("DSA_REQUESTS_PER_DAY must be between 1 and 100000")
    app = FastAPI(title="DSA Scheduler", version="0.1.0", description="Draft study proposals only. Local development API.")
    app.add_middleware(BodyLimit)
    hosts = os.environ.get("DSA_ALLOWED_HOSTS", "127.0.0.1,localhost,[::1],testserver").split(",")
    if "*" in hosts:
        raise ValueError("configure explicit DSA_ALLOWED_HOSTS instead of a wildcard")
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=hosts)

    bearer = HTTPBearer(auto_error=False)

    def authorize(request: Request, credentials: HTTPAuthorizationCredentials | None = Depends(bearer)):
        if not key:
            raise HTTPException(503, "Planning is disabled until DSA_API_KEY is configured")
        if not credentials or not secrets.compare_digest(credentials.credentials.encode(), key.encode()):
            raise HTTPException(401, "A valid bearer token is required", headers={"WWW-Authenticate": "Bearer"})
        subject = request.headers.get("x-student-id", "service")
        if subject != "service":
            try:
                subject = str(UUID(subject))
            except ValueError as error:
                raise HTTPException(422, "X-Student-ID must be a UUID supplied by the authenticated host") from error
        if not history.consume(subject, quota):
            raise HTTPException(429, "Daily scheduler quota reached", headers={"Retry-After": "86400"})

    def student(x_student_id: UUID = Header()):
        return str(x_student_id)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_request: Request, error: RequestValidationError):
        # Avoid echoing submitted data or internal validation contexts in errors.
        return JSONResponse({"detail": [{"loc": list(e["loc"]), "msg": e["msg"], "type": e["type"]}
                                        for e in error.errors()]}, status_code=422)

    def plan(operation):
        try:
            return operation()
        except (ValueError, RecursionError) as error:
            message = "Prerequisite depth exceeds the supported limit" if isinstance(error, RecursionError) else str(error)
            raise HTTPException(422, message) from error

    @app.exception_handler(Conflict)
    async def conflict(_request: Request, error: Conflict):
        return JSONResponse({"detail": str(error)}, status_code=409)

    auth = [Depends(authorize)]

    @app.get("/health", response_model=HealthResponse)
    def health():
        return {"status": "ok", "planning_configured": bool(key), "storage": history.backend}

    @app.get("/v1/sheets", response_model=list[SheetSummary], dependencies=auth)
    def list_sheets():
        return [{"sheet_id": sheet["sheet_id"], "version": sheet["version"],
                 "entry_count": sheet["statistics"]["entry_count"],
                 "unique_problem_count": sheet["statistics"]["unique_problem_count"]} for sheet in sheets.values()]

    @app.get("/v1/concepts", dependencies=auth)
    def concepts():
        return concept_taxonomy.concept_list(curation, taxonomy)

    @app.get("/v1/coverage", dependencies=auth)
    def concept_coverage():
        return concept_taxonomy.coverage(curation, taxonomy)

    @app.get("/v1/sheets/{sheet_id}/entries", dependencies=auth)
    def sheet_entries(sheet_id: str):
        if sheet_id not in sheets:
            raise HTTPException(404, "sheet not found")
        sheet = sheets[sheet_id]
        access = {p["id"]: p["paid_only"] for p in sheet["problems"]}
        dead = set(sheet.get("not_found", []))
        return {"version": sheet["version"], "entries": [{"entry_id": e["entry_id"], "title": e["title"],
                "group": " / ".join(e["group_path"]), "problem_id": e["problem_id"],
                "paid_only": access.get(e["problem_id"])}
                for e in sheet["entries"] if e["kind"] == "practice"
                and e["problem_id"] not in dead]}

    @app.post("/v1/plans", response_model=PlanResponse, response_model_exclude_none=True, dependencies=auth)
    def custom_plan(body: PlanRequest):
        return plan(lambda: generate_plan(body.model_dump()))

    @app.post("/v1/plans/leetcode", response_model=PlanResponse, response_model_exclude_none=True, dependencies=auth)
    def leetcode_plan(body: LeetCodeRequest):
        return plan(lambda: generate_plan(prepare_request(body.model_dump(), catalogue, curation)))

    @app.post("/v1/plans/sheet", response_model=PlanResponse, response_model_exclude_none=True, dependencies=auth)
    def sheet_plan(body: SheetRequest):
        return plan(lambda: generate_sheet_plan(body.model_dump(exclude_none=True), sheets[body.sheet_id]))

    @app.post("/v1/recommendations", response_model=RecommendationResponse, dependencies=auth)
    def recommendation(body: RecommendationRequest):
        return recommend(body.focus, body.level, body.daily_minutes, body.days)

    @app.post("/v1/attempts", response_model=AttemptRequest, dependencies=auth)
    def record_attempt(body: AttemptRequest, actor: str = Depends(student)):
        calibration = None
        if body.problem_id not in problem_index:
            raise HTTPException(422, "problem_id is not in a supported catalogue")
        if body.attempt_date > datetime.now(ZoneInfo(body.timezone)).date().isoformat():
            raise HTTPException(422, "attempts cannot be recorded in the future")
        if body.session_id:
            session = next((s for s in history.locked(actor) if s["session_id"] == body.session_id
                            and s["problem_id"] == body.problem_id and s["goal_id"] == body.goal_id
                            and s["date"] == body.attempt_date), None)
            if session is None:
                raise HTTPException(422, "session_id does not match this student's confirmed assignment")
            if body.estimated_minutes != session["estimated_minutes"]:
                raise HTTPException(422, "estimated_minutes must match the confirmed assignment")
            calibration = {"session_kind": session["kind"],
                           "baseline_minutes": session.get("baseline_estimated_minutes") or session["estimated_minutes"]}
        return history.record(actor, body.model_dump(), calibration=calibration)

    @app.get("/v1/progress", dependencies=auth)
    def student_progress(actor: str = Depends(student)):
        attempts = history.attempts(actor)
        return {"progress": progress(attempts), "attempts": attempts}

    @app.post("/v1/proposals", response_model=ProposalResponse, response_model_exclude_none=True, dependencies=auth)
    def proposal(body: StudyRequest, actor: str = Depends(student)):
        def create():
            req = body.model_dump(exclude_none=True)
            if not body.sheet_id:
                raise ValueError("choose a sheet explicitly after requesting a recommendation")
            if body.start_date < datetime.now(ZoneInfo(body.timezone)).date().isoformat():
                raise ValueError("replanning must start today or later")
            req["sheet_id"] = body.sheet_id
            if body.sheet_id == "custom-leetcode-starter":
                req["mode"] = "concept_coverage"
                unknown = set(body.target_concepts) - set(concept_taxonomy.reviewed_concepts(curation))
                if unknown:
                    raise ValueError(f"these concepts have no reviewed problems yet: {sorted(unknown)}")
                req["target_concepts"] = body.target_concepts or concept_taxonomy.reviewed_concepts(curation)
                prepared = prepare_request(req, catalogue, curation)
                level_factor = {"beginner": 1.25, "intermediate": 1.0, "advanced": 0.8}[body.level]
                for problem in prepared["problems"]:
                    problem["estimated_minutes"] = max(1, round(problem["estimated_minutes"] * level_factor))
            else:
                sheet = sheets[body.sheet_id]
                req["estimates"] = {p["id"]: body.default_estimated_minutes for p in sheet["problems"]}
                prepared = prepare_sheet_request(req, sheet)
            version = history.version(actor, body.goal_id)
            attempts = history.attempts(actor)
            result = adaptive_plan(prepared, attempts, history.locked(actor, body.goal_id))
            if body.sheet_id != "custom-leetcode-starter":
                result["source_sheet_scope"] = {
                    "scope": "explicit_subset" if body.selected_entry_ids is not None else "unique_practice_problems",
                    "total_source_entries": len(sheet["entries"]),
                    "selected_source_entries": len(body.selected_entry_ids) if body.selected_entry_ids else len(sheet["entries"]),
                    "learning_and_contests_scheduled": False,
                    "repeated_problem_policy": "Keep all memberships; schedule each canonical problem once.",
                    "skipped_not_found": skipped_not_found(req, sheet),
                }
            return history.save(actor, body.goal_id, req, result, version,
                                max((a["recorded_order"] for a in attempts), default=0))
        return plan(create)

    @app.post("/v1/proposals/{proposal_id}/confirm", response_model=ProposalResponse, response_model_exclude_none=True, dependencies=auth)
    def confirm(proposal_id: UUID, actor: str = Depends(student)):
        try:
            return history.confirm(actor, str(proposal_id))
        except LookupError as error:
            raise HTTPException(404, "proposal not found") from error

    prerequisites = {i: m.get("prerequisite_ids", []) for i, m in curation["problems"].items()}

    def check_order(actor, goal, session, new_date):
        """A moved practice session must stay after its confirmed prerequisites and before its dependents."""
        if session["kind"] != "practice":
            return
        def ancestors(identity):
            seen, todo = set(), list(prerequisites.get(identity, []))
            while todo:
                parent = todo.pop()
                if parent not in seen:
                    seen.add(parent)
                    todo.extend(prerequisites.get(parent, []))
            return seen
        before = ancestors(session["problem_id"])
        for other in history.locked(actor, goal):
            if other["session_id"] == session["session_id"] or other["kind"] != "practice":
                continue
            if other["problem_id"] in before and other["date"] > new_date:
                raise ValueError(f"{other['title']} is a prerequisite and is confirmed for {other['date']}; move to that date or later")
            if session["problem_id"] in ancestors(other["problem_id"]) and other["date"] < new_date:
                raise ValueError(f"{other['title']} depends on this problem and is confirmed for {other['date']}; move to that date or earlier")

    @app.post("/v1/sessions/{session_id}/changes", dependencies=auth)
    def preview_session_change(session_id: UUID, body: SessionChangeRequest, actor: str = Depends(student)):
        today = datetime.now(ZoneInfo(body.timezone)).date().isoformat()
        def create():
            session = next((s for s in history.locked(actor, body.goal_id) if s["session_id"] == str(session_id)), None)
            if session is None:
                raise LookupError()
            if body.action == "move":
                check_order(actor, body.goal_id, session, body.new_date)
            return history.preview_change(actor, body.goal_id, str(session_id), body.action, body.new_date, today)
        try:
            return plan(create)
        except LookupError as error:
            raise HTTPException(404, "confirmed session not found") from error

    @app.post("/v1/session-changes/{change_id}/confirm", dependencies=auth)
    def confirm_session_change(change_id: UUID, body: ChangeConfirmRequest, actor: str = Depends(student)):
        try:
            return history.confirm_change(actor, str(change_id), str(UUID(body.session_id)),
                                          datetime.now(ZoneInfo(body.timezone)).date().isoformat())
        except LookupError as error:
            raise HTTPException(404, "change not found") from error

    @app.get("/v1/sessions", dependencies=auth)
    def sessions(day: str, actor: str = Depends(student)):
        from datetime import date
        try:
            if date.fromisoformat(day).isoformat() != day:
                raise ValueError()
        except ValueError as error:
            raise HTTPException(422, "day must be YYYY-MM-DD") from error
        return {"sessions": [s for s in history.locked(actor) if s["date"] == day]}

    @app.get("/v1/upcoming", dependencies=auth)
    def upcoming(goal_id: UUID, from_day: str, actor: str = Depends(student)):
        from datetime import date
        try:
            if date.fromisoformat(from_day).isoformat() != from_day:
                raise ValueError()
        except ValueError as error:
            raise HTTPException(422, "from_day must be YYYY-MM-DD") from error
        rows = [s for s in history.locked(actor, str(goal_id)) if s["date"] >= from_day]
        return {"sessions": sorted(rows, key=lambda s: (s["date"], s["kind"] != "retry", s["kind"] != "revision", s["title"]))}

    @app.get("/v1/student-data", dependencies=auth)
    def export_student(actor: str = Depends(student)):
        return history.export(actor)

    @app.delete("/v1/student-data", dependencies=auth)
    def delete_student(actor: str = Depends(student)):
        history.delete(actor)
        return {"deleted": True}

    return app


app = create_app()
