"""Transactional student history on SQLite (local use, tests) or Postgres (hosted).

The planning logic is shared. Each backend provides a transaction that can take
a per-student write lock, so concurrent requests for one student serialize
while different students never block each other on Postgres.
"""

from contextlib import contextmanager
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import sqlite3
from uuid import NAMESPACE_URL, uuid5


class Conflict(ValueError):
    pass


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


SQLITE_SCHEMA = """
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
"""


class _Store:
    """Backend-neutral history. Subclasses implement `transaction(lock=None)`.

    SQL uses `?` placeholders and only syntax both SQLite and Postgres accept.
    """

    def transaction(self, lock=None):
        raise NotImplementedError

    def _one(self, sql, params=()):
        with self.transaction() as db:
            return db.one(sql, params)

    def _all(self, sql, params=()):
        with self.transaction() as db:
            return db.all(sql, params)

    def consume(self, subject, limit, day=None):
        day = day or datetime.now(timezone.utc).date().isoformat()
        with self.transaction(lock=subject) as db:
            row = db.one("select count from quota where subject=? and day=?", (subject, day))
            count = row["count"] if row else 0
            if count >= limit:
                return False
            db.run("insert into quota(subject,day,count) values(?,?,1) "
                   "on conflict(subject,day) do update set count=quota.count+1", (subject, day))
            cutoff = (date.fromisoformat(day) - timedelta(days=7)).isoformat()
            db.run("delete from quota where subject=? and day < ?", (subject, cutoff))
            return True

    def record(self, student, attempt, *, calibration=None):
        stored = {**attempt, "calibration": calibration} if calibration else attempt
        payload = json.dumps(stored, sort_keys=True)
        with self.transaction(lock=student) as db:
            old = db.one("select payload from attempts where student=? and attempt_id=?", (student, attempt["attempt_id"]))
            if old:
                existing = json.loads(old["payload"])
                existing.pop("calibration", None)
                if existing != attempt:
                    raise Conflict("attempt_id was already used for different data")
            else:
                db.run("insert into attempts(student,attempt_id,payload) values(?,?,?)", (student, attempt["attempt_id"], payload))
        return attempt

    def attempts(self, student):
        return [{**json.loads(row["payload"]), "recorded_order": row["seq"]}
                for row in self._all("select seq,payload from attempts where student=? order by seq", (student,))]

    def version(self, student, goal):
        row = self._one("select version from versions where student=? and goal=?", (student, goal))
        return row["version"] if row else 0

    def save(self, student, goal, request, plan, base_version, history_order=0):
        plan = deepcopy(plan)
        digest = hashlib.sha256(json.dumps([student, goal, base_version, history_order, request, plan], sort_keys=True).encode()).hexdigest()
        proposal_id = str(uuid5(NAMESPACE_URL, digest))
        for session in plan["sessions"]:
            session["session_id"] = str(uuid5(NAMESPACE_URL, json.dumps([student, goal, session["date"], session["problem_id"], session["kind"]])))
        result = {"proposal_id": proposal_id, "goal_id": goal, "base_version": base_version, "plan": plan,
                  "history_order": history_order}
        with self.transaction() as db:
            db.run("insert into proposals(student,id,goal,base_version,payload) values(?,?,?,?,?) on conflict do nothing",
                   (student, proposal_id, goal, base_version, json.dumps(result)))
        return result

    def confirm(self, student, proposal_id):
        with self.transaction(lock=student) as db:
            row = db.one("select goal,base_version,confirmed,payload from proposals where student=? and id=?", (student, proposal_id))
            if not row:
                raise LookupError("proposal not found")
            result = json.loads(row["payload"])
            if not row["confirmed"]:
                state = db.one("select version from versions where student=? and goal=?", (student, row["goal"]))
                version = state["version"] if state else 0
                if version != row["base_version"]:
                    raise Conflict("a newer plan was confirmed; regenerate this proposal")
                current = db.one("select coalesce(max(seq),0) as n from attempts where student=?", (student,))["n"]
                if current != result["history_order"]:
                    raise Conflict("attempt history changed; regenerate this proposal")
                # Never apply a plan that overbooks confirmed work.
                if result["plan"]["locked_budget_conflicts"]:
                    raise Conflict("resolve the confirmed-session budget conflict before confirming")
                db.run("insert into versions(student,goal,version) values(?,?,?) "
                       "on conflict(student,goal) do update set version=excluded.version", (student, row["goal"], version + 1))
                db.run("update proposals set confirmed=1 where student=? and id=?", (student, proposal_id))
            return {**result, "confirmed": True}

    def locked(self, student, goal=None):
        """Confirmed sessions with confirmed changes applied, replayed in goal-version order.

        Every confirmation (plan or change) bumps the goal version by one, so a
        change only affects sessions confirmed before it, never a later plan that
        happens to reuse a deterministic session id.
        """
        with self.transaction() as db:
            proposals = db.all("select goal,base_version,payload from proposals where student=? and confirmed=1", (student,))
            changes = db.all("select goal,base_version,payload from session_changes where student=? and confirmed=1", (student,))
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
        with self.transaction() as db:
            db.run("insert into session_changes(student,id,goal,session_id,base_version,created_at,payload) "
                   "values(?,?,?,?,?,?,?) on conflict do nothing",
                   (student, change_id, goal, session_id, version, _now(), json.dumps(result)))
        return {**result, "confirmed": False}

    def confirm_change(self, student, change_id, session_id, today):
        with self.transaction(lock=student) as db:
            row = db.one("select goal,session_id,base_version,confirmed,confirmed_at,payload from session_changes "
                         "where student=? and id=?", (student, change_id))
            # The caller names the session it means to change, so a mixed-up id changes nothing.
            if not row or row["session_id"] != session_id:
                raise LookupError("change not found")
            result = json.loads(row["payload"])
            if row["confirmed"]:
                return {**result, "confirmed": True, "confirmed_at": row["confirmed_at"]}
            state = db.one("select version from versions where student=? and goal=?", (student, row["goal"]))
            version = state["version"] if state else 0
            if version != row["base_version"]:
                raise Conflict("this goal's confirmed plan changed after the preview; preview the change again")
            used = db.all("select payload from attempts where student=?", (student,))
            if any(json.loads(a["payload"]).get("session_id") == row["session_id"] for a in used):
                raise Conflict("an attempt was recorded for this session; its history is kept and it cannot be changed")
            if result["session"]["date"] < today:
                raise Conflict("past sessions cannot be changed")
            confirmed_at = _now()
            db.run("insert into versions(student,goal,version) values(?,?,?) "
                   "on conflict(student,goal) do update set version=excluded.version", (student, row["goal"], version + 1))
            db.run("update session_changes set confirmed=1, confirmed_at=? where student=? and id=?",
                   (confirmed_at, student, change_id))
            return {**result, "confirmed": True, "confirmed_at": confirmed_at}

    def changes(self, student):
        return [{**json.loads(r["payload"]), "confirmed": bool(r["confirmed"]), "created_at": r["created_at"],
                 "confirmed_at": r["confirmed_at"]}
                for r in self._all("select payload,confirmed,created_at,confirmed_at from session_changes "
                                   "where student=? order by created_at,id", (student,))]

    def _check_changeable(self, student, session, today):
        if session["date"] < today:
            raise ValueError("past sessions cannot be changed")
        if any(a.get("session_id") == session["session_id"] for a in self.attempts(student)):
            raise ValueError("an attempt was recorded for this session; its history is kept and it cannot be changed")

    def students(self):
        """Every student with stored scheduler data, for aggregate pilot reports."""
        rows = self._all("select student from attempts union select student from proposals order by student")
        return [row["student"] for row in rows]

    def export(self, student):
        proposals = [{**json.loads(r["payload"]), "confirmed": bool(r["confirmed"])}
                     for r in self._all("select payload,confirmed from proposals where student=?", (student,))]
        return {"attempts": self.attempts(student), "proposals": proposals, "session_changes": self.changes(student)}

    def delete(self, student):
        with self.transaction(lock=student) as db:
            for table in ("attempts", "proposals", "versions", "session_changes"):
                db.run(f"delete from {table} where student=?", (student,))
            db.run("delete from quota where subject=?", (student,))


class _SQLiteTx:
    def __init__(self, db):
        self.db = db

    def run(self, sql, params=()):
        self.db.execute(sql, params)

    def one(self, sql, params=()):
        return self.db.execute(sql, params).fetchone()

    def all(self, sql, params=()):
        return self.db.execute(sql, params).fetchall()


class History(_Store):
    """SQLite file history for local development and tests."""

    backend = "sqlite"

    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(self.path, timeout=10)
        try:
            # WAL is stored in the file, so set it once here, not per connection.
            db.execute("pragma journal_mode=WAL")
            db.executescript(SQLITE_SCHEMA)
        finally:
            db.close()

    @contextmanager
    def transaction(self, lock=None):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        try:
            with db:
                if lock is not None:
                    # SQLite has one writer at a time: take it up front.
                    db.execute("begin immediate")
                yield _SQLiteTx(db)
        finally:
            db.close()


class _PostgresTx:
    def __init__(self, cursor):
        self.cursor = cursor

    @staticmethod
    def _sql(sql):
        return sql.replace("?", "%s")

    def run(self, sql, params=()):
        self.cursor.execute(self._sql(sql), params)

    def one(self, sql, params=()):
        self.cursor.execute(self._sql(sql), params)
        return self.cursor.fetchone()

    def all(self, sql, params=()):
        self.cursor.execute(self._sql(sql), params)
        return self.cursor.fetchall()


class PostgresHistory(_Store):
    """Postgres history. Tables live in the `dsa` schema, created by the app's
    Supabase migrations, never by this service; the connecting role's
    search_path selects that schema.
    """

    backend = "postgres"

    def __init__(self, url, max_size=4):
        from psycopg.rows import dict_row
        from psycopg_pool import ConnectionPool

        # prepare_threshold=None: Supabase's transaction pooler cannot keep
        # prepared statements between transactions.
        self.pool = ConnectionPool(url, min_size=0, max_size=max_size, open=True, timeout=10,
                                   kwargs={"row_factory": dict_row, "prepare_threshold": None, "connect_timeout": 10})
        with self.transaction() as db:
            if db.one("select to_regclass('attempts') as t")["t"] is None:
                raise RuntimeError("the dsa schema is missing; apply the Supabase migrations first")

    @contextmanager
    def transaction(self, lock=None):
        with self.pool.connection() as conn:
            with conn.transaction():
                with conn.cursor() as cursor:
                    if lock is not None:
                        cursor.execute("select pg_advisory_xact_lock(hashtextextended(%s, 0))", (f"dsa:{lock}",))
                    yield _PostgresTx(cursor)

    def close(self):
        self.pool.close()
