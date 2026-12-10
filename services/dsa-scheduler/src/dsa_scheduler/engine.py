"""Versioned JSON contract and deterministic, prerequisite-aware planning."""

from datetime import date
from random import Random
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def _integer(value, name, minimum=0):
    if type(value) is not int or value < minimum:
        raise ValueError(f"{name} must be an integer >= {minimum}")
    return value


def _strings(value, name):
    if not isinstance(value, list) or any(not isinstance(v, str) or not v.strip() for v in value):
        raise ValueError(f"{name} must be a list of nonempty strings")
    if len(set(value)) != len(value):
        raise ValueError(f"{name} must not contain duplicates")
    return value


def _date(value, name):
    if not isinstance(value, str):
        raise ValueError(f"{name} must be YYYY-MM-DD")
    try:
        parsed = date.fromisoformat(value)
    except ValueError as error:
        raise ValueError(f"{name} must be YYYY-MM-DD") from error
    if parsed.isoformat() != value:
        raise ValueError(f"{name} must be YYYY-MM-DD")
    return parsed


def generate_plan(request):
    """Return a proposal only; never persist tasks or allocate clock times.

    Budgets are minutes allocated specifically to DSA by the host application,
    after commitments and competing goals. Dates are inclusive local dates.
    Prerequisites mean earlier completion in the proposed ordering, not a claim
    that the student has already mastered a concept.
    """
    if not isinstance(request, dict) or request.get("schema_version") != "1":
        raise ValueError("schema_version must be '1'")
    for field in ("dataset_version", "sheet_id", "timezone"):
        if not isinstance(request.get(field), str) or not request[field].strip():
            raise ValueError(f"{field} is required")
    try:
        ZoneInfo(request["timezone"])
    except (ZoneInfoNotFoundError, ValueError) as error:
        raise ValueError("timezone must be an available IANA timezone") from error
    mode = request.get("mode")
    if mode not in ("sheet", "concept_coverage"):
        raise ValueError("mode must be sheet or concept_coverage")
    start = _date(request.get("start_date"), "start_date")
    deadline = _date(request.get("deadline"), "deadline")
    if deadline < start:
        raise ValueError("deadline must be on or after start_date")
    seed = _integer(request.get("seed", 0), "seed")
    revision = _integer(request.get("revision_percent", 20), "revision_percent")
    if revision > 50:
        raise ValueError("revision_percent must be <= 50")
    concepts = _strings(request.get("target_concepts", []), "target_concepts")
    if mode == "concept_coverage" and not concepts:
        raise ValueError("concept_coverage requires target_concepts")
    completed = set(_strings(request.get("completed_problem_ids", []), "completed_problem_ids"))
    problems = request.get("problems")
    if not isinstance(problems, list) or not problems:
        raise ValueError("problems must be a nonempty list")
    catalogue = {}
    for problem in problems:
        if not isinstance(problem, dict):
            raise ValueError("each problem must be an object")
        for field in ("id", "title"):
            if not isinstance(problem.get(field), str) or not problem[field].strip():
                raise ValueError(f"problem {field} is required")
        identity = problem["id"]
        if identity in catalogue:
            raise ValueError(f"duplicate canonical problem id: {identity}")
        _integer(problem.get("estimated_minutes"), "estimated_minutes", 1)
        if problem.get("not_before_date"):
            _date(problem["not_before_date"], "not_before_date")
        _strings(problem.get("concepts"), "problem concepts")
        _strings(problem.get("prerequisite_ids", []), "prerequisite_ids")
        catalogue[identity] = problem
    if completed - catalogue.keys():
        raise ValueError("completed_problem_ids must reference the supplied catalogue")
    for problem in problems:
        if set(problem.get("prerequisite_ids", [])) - catalogue.keys():
            raise ValueError(f"unknown prerequisites for {problem['id']}")

    visiting, visited = set(), set()

    def visit(identity):
        if identity in visiting:
            raise ValueError("problem prerequisites contain a cycle")
        if identity in visited:
            return
        visiting.add(identity)
        for parent in catalogue[identity].get("prerequisite_ids", []):
            visit(parent)
        visiting.remove(identity)
        visited.add(identity)

    for identity in catalogue:
        visit(identity)

    sheet_ids = _strings(request.get("sheet_problem_ids", []), "sheet_problem_ids")
    if mode == "sheet" and not sheet_ids:
        raise ValueError("sheet mode requires ordered sheet_problem_ids")
    if set(sheet_ids) - catalogue.keys():
        raise ValueError("sheet_problem_ids must reference the catalogue")
    if mode == "sheet":
        preceding = set(completed)
        for identity in sheet_ids:
            if identity not in completed and set(catalogue[identity].get("prerequisite_ids", [])) - preceding:
                raise ValueError("sheet order must include prerequisites first (or mark them completed)")
            preceding.add(identity)

    budgets = request.get("daily_budgets")
    if not isinstance(budgets, list):
        raise ValueError("daily_budgets must be a list")
    days = {}
    for budget in budgets:
        if not isinstance(budget, dict):
            raise ValueError("each daily budget must be an object")
        day = _date(budget.get("date"), "budget date")
        if day < start or day > deadline or day in days:
            raise ValueError("budget dates must be unique and within the planning window")
        minutes = _integer(budget.get("minutes"), "daily minutes")
        if minutes > 1440:
            raise ValueError("daily minutes must be <= 1440")
        reserve = (minutes * revision + 99) // 100
        days[day] = {"date": day.isoformat(), "budget_minutes": minutes,
                     "revision_reserved_minutes": reserve, "study_minutes": 0, "assignments": []}

    covered = set().union(*(set(catalogue[p]["concepts"]) for p in completed)) if completed else set()
    done = set(completed)
    candidates = [p for p in (sheet_ids if mode == "sheet" else sorted(catalogue)) if p not in done]
    rng = Random(seed)
    if mode == "concept_coverage":
        rng.shuffle(candidates)
    # Keep only targets and their transitive prerequisites in custom mode.
    relevant = set()

    def include(identity):
        if identity in relevant:
            return
        relevant.add(identity)
        for parent in catalogue[identity].get("prerequisite_ids", []):
            include(parent)

    if mode == "concept_coverage":
        for identity in candidates:
            if set(catalogue[identity]["concepts"]) & (set(concepts) - covered):
                include(identity)
        candidates = [identity for identity in candidates if identity in relevant]

    for day in sorted(days):
        entry = days[day]
        remaining = entry["budget_minutes"] - entry["revision_reserved_minutes"]
        while candidates and (mode == "sheet" or set(concepts) - covered):
            needed = set(candidates)
            if mode == "concept_coverage":
                # Drop redundant alternatives as coverage grows, but retain the
                # prerequisite chain of every still-uncovered target candidate.
                needed = set()

                def require(identity):
                    if identity in done or identity in needed:
                        return
                    needed.add(identity)
                    for parent in catalogue[identity].get("prerequisite_ids", []):
                        require(parent)

                for identity in candidates:
                    if set(catalogue[identity]["concepts"]) & (set(concepts) - covered):
                        require(identity)
            eligible = [p for p in candidates
                        if p in needed and set(catalogue[p].get("prerequisite_ids", [])) <= done
                        and day.isoformat() >= catalogue[p].get("not_before_date", start.isoformat())
                        and catalogue[p]["estimated_minutes"] <= remaining]
            if mode == "sheet":
                eligible = [candidates[0]] if candidates[0] in eligible else []
            elif eligible:
                # Stable seeded tie-breaking after coverage gain; allow prerequisites
                # with zero direct gain so prerequisites can unlock target concepts.
                eligible.sort(key=lambda p: -len(set(catalogue[p]["concepts"]) & (set(concepts) - covered)))
            if not eligible:
                break
            identity = eligible[0]
            problem = catalogue[identity]
            entry["assignments"].append({"problem_id": identity, "title": problem["title"],
                                         "estimated_minutes": problem["estimated_minutes"]})
            entry["study_minutes"] += problem["estimated_minutes"]
            remaining -= problem["estimated_minutes"]
            done.add(identity)
            covered.update(problem["concepts"])
            candidates.remove(identity)

    uncovered = sorted(set(concepts) - covered)
    feasible = not candidates if mode == "sheet" else not uncovered
    unscheduled = candidates if mode == "sheet" else [p for p in candidates if set(catalogue[p]["concepts"]) & set(uncovered)]
    return {
        "schema_version": "1", "algorithm_version": "heuristic-v1",
        "dataset_version": request["dataset_version"],
        "sheet_id": request["sheet_id"], "seed": seed, "timezone": request["timezone"],
        "feasible": feasible,
        "days": [days[day] for day in sorted(days)],
        "uncovered_concepts": uncovered,
        "unscheduled_problem_ids": unscheduled,
        "assumptions": ["Estimates are caller-supplied study time, not guaranteed solve times.",
                        "Revision time is reserved; specific revision problems are not assigned yet.",
                        "Prerequisites assume successful completion of earlier assignments.",
                        "Problems are atomic sessions; clock placement belongs to the host planner."],
        "alternatives": [] if feasible else ["Increase allocated DSA minutes or extend the deadline.",
                                               "Explicitly choose a smaller sheet scope or fewer target concepts."],
    }
