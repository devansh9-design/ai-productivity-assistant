"""Transactional SQLite adapter for local/container deployments with a durable disk."""

from contextlib import contextmanager
from copy import deepcopy
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sqlite3
from uuid import NAMESPACE_URL, uuid5


class Conflict(ValueError):
    pass


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class History:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connection() as db:
            db.executescript("""
                create table if not exists attempts (
                    seq integer primary key autoincrement, student text not null,
                    attempt_id text not null, payload text not null, unique(student, attempt_id));
                create table if not exists proposals (
                    student text not null, id text not null, goal text not null,
                    base_version integer not null, confirmed integer not null default 0,
                    payload text not null, primary key(student,id));
                create table if not exists versions (
                    student text not null, goal text not null, version integer not null,
                    primary key(student,goal));
                create table if not exists session_changes (
                    student text not null, id text not null, goal text not null, session_id text not null,
                    base_version integer not null, confirmed integer not null default 0,
                    created_at text not null, confirmed_at text, payload text not null,
                    primary key(student,id));
                create table if not exists quota (
                    subject text not null, day text not null, count integer not null,
                    primary key(subject,day));
            """)

    @contextmanager
    def connection(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("pragma foreign_keys=on")
        db.execute("pragma journal_mode=WAL")
        try:
            with db:
                yield db
        finally:
            db.close()

    def consume(self, subject, limit, day=None):
        day = day or datetime.now(timezone.utc).date().isoformat()
        with self.connection() as db:
            db.execute("begin immediate")
            row = db.execute("select count from quota where subject=? and day=?", (subject, day)).fetchone()
            count = row[0] if row else 0
            if count >= limit:
                return False
            db.execute("insert into quota values(?,?,1) on conflict(subject,day) do update set count=count+1", (subject, day))
            db.execute("delete from quota where day < date(?, '-7 days')", (day,))
            return True

    def record(self, student, attempt, *, calibration=None):
        stored = {**attempt, "calibration": calibration} if calibration else attempt
        payload = json.dumps(stored, sort_keys=True)
        with self.connection() as db:
            db.execute("begin immediate")
            old = db.execute("select payload from attempts where student=? and attempt_id=?", (student, attempt["attempt_id"])).fetchone()
            if old:
                existing = json.loads(old[0])
                existing.pop("calibration", None)
                if existing != attempt:
                    raise Conflict("attempt_id was already used for different data")
            else:
                db.execute("insert into attempts(student,attempt_id,payload) values(?,?,?)", (student, attempt["attempt_id"], payload))
        return attempt

    def attempts(self, student):
        with self.connection() as db:
            return [{**json.loads(row["payload"]), "recorded_order": row["seq"]}
                    for row in db.execute("select seq,payload from attempts where student=? order by seq", (student,))]

    def version(self, student, goal):
        with self.connection() as db:
            row = db.execute("select version from versions where student=? and goal=?", (student, goal)).fetchone()
            return row[0] if row else 0

    def save(self, student, goal, request, plan, base_version, history_order=0):
        plan = deepcopy(plan)
        digest = hashlib.sha256(json.dumps([student, goal, base_version, history_order, request, plan], sort_keys=True).encode()).hexdigest()
        proposal_id = str(uuid5(NAMESPACE_URL, digest))
        for session in plan["sessions"]:
            session["session_id"] = str(uuid5(NAMESPACE_URL, json.dumps([student, goal, session["date"], session["problem_id"], session["kind"]])))
        result = {"proposal_id": proposal_id, "goal_id": goal, "base_version": base_version, "plan": plan,
                  "history_order": history_order}
        with self.connection() as db:
            db.execute("insert or ignore into proposals(student,id,goal,base_version,payload) values(?,?,?,?,?)",
                       (student, proposal_id, goal, base_version, json.dumps(result)))
        return result

    def confirm(self, student, proposal_id):
        with self.connection() as db:
            db.execute("begin immediate")
            row = db.execute("select * from proposals where student=? and id=?", (student, proposal_id)).fetchone()
            if not row:
                raise LookupError("proposal not found")
            result = json.loads(row["payload"])
            if not row["confirmed"]:
                state = db.execute("select version from versions where student=? and goal=?", (student, row["goal"])).fetchone()
                version = state[0] if state else 0
                if version != row["base_version"]:
                    raise Conflict("a newer plan was confirmed; regenerate this proposal")
                current_order = db.execute("select coalesce(max(seq),0) from attempts where student=?", (student,)).fetchone()[0]
                if current_order != result["history_order"]:
                    raise Conflict("attempt history changed; regenerate this proposal")
                # Never apply a plan that overbooks confirmed work.
                if result["plan"]["locked_budget_conflicts"]:
                    raise Conflict("resolve the confirmed-session budget conflict before confirming")
                db.execute("insert into versions values(?,?,?) on conflict(student,goal) do update set version=excluded.version",
                           (student, row["goal"], version + 1))
                db.execute("update proposals set confirmed=1 where student=? and id=?", (student, proposal_id))
            return {**result, "confirmed": True}

    def locked(self, student, goal=None):
        """Confirmed sessions with confirmed changes applied, replayed in goal-version order.

        Every confirmation (plan or change) bumps the goal version by one, so a
        change only affects sessions confirmed before it, never a later plan that
        happens to reuse a deterministic session id.
        """
        with self.connection() as db:
            proposals = db.execute("select goal,base_version,payload from proposals where student=? and confirmed=1", (student,)).fetchall()
            changes = db.execute("select goal,base_version,payload from session_changes where student=? and confirmed=1", (student,)).fetchall()
        events = [(row["goal"], row["base_version"], json.loads(row["payload"]), "plan") for row in proposals]
        events += [(row["goal"], row["base_version"], json.loads(row["payload"]), "change") for row in changes]
        sessions = {}
        for row_goal, _version, payload, kind in sorted(events, key=lambda e: (e[0], e[1])):
            if goal is not None and row_goal != goal:
                continue
            if kind == "plan":
                for session in payload["plan"]["sessions"]:
                    sessions[session["session_id"]] = {**session, "goal_id": row_goal, "locked": True}
            else:
                sessions.pop(payload["session"]["session_id"], None)
                if payload["replacement"]:
                    sessions[payload["replacement"]["session_id"]] = payload["replacement"]
        return list(sessions.values())

    def preview_change(self, student, goal, session_id, action, new_date, today):
        """Store an unconfirmed cancel/move of one confirmed session; nothing changes until confirmed."""
        session = next((s for s in self.locked(student, goal) if s["session_id"] == session_id), None)
        if session is None:
            raise LookupError("confirmed session not found")
        self._check_changeable(student, session, today)
        replacement = None
        if action == "move":
            if new_date is None or new_date < today:
                raise ValueError("move a session to today or a later date")
            if new_date == session["date"]:
                raise ValueError("the session is already on that date")
            new_id = str(uuid5(NAMESPACE_URL, json.dumps([student, goal, session_id, "moved", new_date])))
            replacement = {**session, "session_id": new_id, "date": new_date, "moved_from_session_id": session_id}
        elif new_date is not None:
            raise ValueError("new_date is only used when moving a session")
        version = self.version(student, goal)
        day = replacement["date"] if replacement else None
        target_minutes = sum(s["estimated_minutes"] for s in self.locked(student, goal) if day and s["date"] == day)
        change_id = str(uuid5(NAMESPACE_URL, json.dumps([student, goal, session_id, action, new_date, version])))
        result = {"change_id": change_id, "goal_id": goal, "base_version": version, "action": action,
                  "session": session, "replacement": replacement,
                  "target_day_confirmed_minutes": target_minutes if replacement else None}
        with self.connection() as db:
            db.execute("insert or ignore into session_changes(student,id,goal,session_id,base_version,created_at,payload) "
                       "values(?,?,?,?,?,?,?)", (student, change_id, goal, session_id, version, _now(), json.dumps(result)))
        return {**result, "confirmed": False}

    def confirm_change(self, student, change_id, session_id, today):
        with self.connection() as db:
            db.execute("begin immediate")
            row = db.execute("select * from session_changes where student=? and id=?", (student, change_id)).fetchone()
            # The caller names the session it means to change, so a mixed-up id changes nothing.
            if not row or row["session_id"] != session_id:
                raise LookupError("change not found")
            result = json.loads(row["payload"])
            if row["confirmed"]:
                return {**result, "confirmed": True, "confirmed_at": row["confirmed_at"]}
            state = db.execute("select version from versions where student=? and goal=?", (student, row["goal"])).fetchone()
            version = state[0] if state else 0
            if version != row["base_version"]:
                raise Conflict("this goal's confirmed plan changed after the preview; preview the change again")
            used = db.execute("select payload from attempts where student=?", (student,)).fetchall()
            if any(json.loads(a["payload"]).get("session_id") == row["session_id"] for a in used):
                raise Conflict("an attempt was recorded for this session; its history is kept and it cannot be changed")
            if result["session"]["date"] < today:
                raise Conflict("past sessions cannot be changed")
            confirmed_at = _now()
            db.execute("insert into versions values(?,?,?) on conflict(student,goal) do update set version=excluded.version",
                       (student, row["goal"], version + 1))
            db.execute("update session_changes set confirmed=1, confirmed_at=? where student=? and id=?",
                       (confirmed_at, student, change_id))
            return {**result, "confirmed": True, "confirmed_at": confirmed_at}

    def changes(self, student):
        with self.connection() as db:
            return [{**json.loads(r["payload"]), "confirmed": bool(r["confirmed"]), "created_at": r["created_at"],
                     "confirmed_at": r["confirmed_at"]}
                    for r in db.execute("select * from session_changes where student=? order by created_at,id", (student,))]

    def _check_changeable(self, student, session, today):
        if session["date"] < today:
            raise ValueError("past sessions cannot be changed")
        if any(a.get("session_id") == session["session_id"] for a in self.attempts(student)):
            raise ValueError("an attempt was recorded for this session; its history is kept and it cannot be changed")

    def export(self, student):
        with self.connection() as db:
            proposals = [{**json.loads(r["payload"]), "confirmed": bool(r["confirmed"])}
                         for r in db.execute("select payload,confirmed from proposals where student=?", (student,))]
        return {"attempts": self.attempts(student), "proposals": proposals, "session_changes": self.changes(student)}

    def delete(self, student):
        with self.connection() as db:
            db.execute("begin immediate")
            for table in ("attempts", "proposals", "versions", "session_changes"):
                db.execute(f"delete from {table} where student=?", (student,))
            db.execute("delete from quota where subject=?", (student,))
