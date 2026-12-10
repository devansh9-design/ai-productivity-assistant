"""Logical backup and restore of the scheduler's own tables.

The free Supabase plan has no automatic backups, so this is the scheduler's
backup path. `dump` takes a consistent snapshot of every table into one JSON
file with a checksum. `restore` loads chosen students into a store where they
have no data yet; it never overwrites a student. `verify` checks that a store
answers exactly as the backup does, through the scheduler's own reads.

Restored attempts keep their order per student but get new sequence numbers,
so unconfirmed drafts made before the backup must be regenerated; confirmed
plans, changes and goal versions are unaffected. Rate-limit counters (`quota`)
are backed up but not restored.

A backup file contains student data. Keep it private and out of the repository.
"""

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import tempfile

from .history import History, PostgresHistory

FORMAT = "dsa-scheduler-backup-v1"
COLUMNS = {
    "attempts": ("seq", "student", "attempt_id", "payload"),
    "proposals": ("student", "id", "goal", "base_version", "confirmed", "payload"),
    "versions": ("student", "goal", "version"),
    "session_changes": ("student", "id", "goal", "session_id", "base_version", "confirmed",
                        "created_at", "confirmed_at", "payload"),
    "quota": ("subject", "day", "count"),
}
ORDER = {"attempts": "seq", "proposals": "student,id", "versions": "student,goal",
         "session_changes": "student,id", "quota": "subject,day"}
STUDENT_TABLES = ("attempts", "proposals", "versions", "session_changes")


def checksum(tables):
    return hashlib.sha256(json.dumps(tables, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def build(tables, backend):
    """Wrap table rows as a backup document. Rows are plain column dicts."""
    tables = {name: [{column: row[column] for column in COLUMNS[name]} for row in tables[name]] for name in COLUMNS}
    return {"format": FORMAT, "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "source_backend": backend, "counts": {name: len(rows) for name, rows in tables.items()},
            "students": sorted({row["student"] for name in STUDENT_TABLES for row in tables[name]}),
            "sha256": checksum(tables), "tables": tables}


def dump(store):
    """One consistent snapshot of every table."""
    if store.backend == "postgres":
        with store.transaction() as db:
            db.run("set transaction isolation level repeatable read")
            tables = {name: db.all(f"select {', '.join(COLUMNS[name])} from {name} order by {ORDER[name]}")
                      for name in COLUMNS}
    else:
        with store.transaction(lock="backup") as db:  # SQLite: hold the write lock for a stable read
            tables = {name: [dict(row) for row in db.all(f"select {', '.join(COLUMNS[name])} from {name} order by {ORDER[name]}")]
                      for name in COLUMNS}
    return build({name: [dict(row) for row in rows] for name, rows in tables.items()}, store.backend)


def check(backup):
    if backup.get("format") != FORMAT:
        raise ValueError(f"not a {FORMAT} file")
    if checksum(backup["tables"]) != backup["sha256"]:
        raise ValueError("backup checksum does not match its contents; the file is damaged or edited")
    return backup


def restore(store, backup, students=None):
    """Load the chosen students (default: all). Refuses if any already has data."""
    check(backup)
    chosen = set(backup["students"] if students is None else students)
    unknown = chosen - set(backup["students"])
    if unknown:
        raise ValueError(f"not in this backup: {sorted(unknown)}")
    tables = backup["tables"]
    with store.transaction(lock="restore") as db:
        for student in sorted(chosen):
            for name in STUDENT_TABLES:
                if db.one(f"select 1 as found from {name} where student=? limit 1", (student,)):
                    raise ValueError(f"{name} already holds data for a student in this restore; nothing was restored")
        for row in tables["attempts"]:  # already in sequence order
            if row["student"] in chosen:
                db.run("insert into attempts(student,attempt_id,payload) values(?,?,?)",
                       (row["student"], row["attempt_id"], row["payload"]))
        for name in ("proposals", "versions", "session_changes"):
            columns = COLUMNS[name]
            for row in tables[name]:
                if row["student"] in chosen:
                    db.run(f"insert into {name}({','.join(columns)}) values({','.join('?' * len(columns))})",
                           tuple(row[c] for c in columns))
    return {"students": len(chosen),
            "rows": {name: sum(row["student"] in chosen for row in tables[name]) for name in STUDENT_TABLES}}


def _view(store, student):
    """What the scheduler serves for a student, minus storage sequence numbers."""
    def strip(rows):
        return [{k: v for k, v in row.items() if k != "recorded_order"} for row in rows]
    exported = store.export(student)
    goals = {p["goal_id"] for p in exported["proposals"]} | {c["goal_id"] for c in exported["session_changes"]}
    return {"attempts": strip(store.attempts(student)),
            "locked": sorted(store.locked(student), key=lambda s: s["session_id"]),
            "proposals": sorted(exported["proposals"], key=lambda p: p["proposal_id"]),
            "session_changes": exported["session_changes"],
            "versions": {goal: store.version(student, goal) for goal in sorted(goals)}}


def verify(store, backup, students=None):
    """Compare a store with the backup through the scheduler's reads. Returns mismatching students."""
    check(backup)
    chosen = sorted(backup["students"] if students is None else students)
    with tempfile.TemporaryDirectory() as folder:
        expected = History(Path(folder) / "expected.sqlite3")
        restore(expected, backup, chosen)
        return [student for student in chosen if _view(store, student) != _view(expected, student)]


def _open(args, parser):
    if args.db:
        return History(args.db)
    if os.environ.get("DSA_DATABASE_URL"):
        return PostgresHistory(os.environ["DSA_DATABASE_URL"])
    parser.error("set DSA_DATABASE_URL or pass --db")


def main():
    parser = argparse.ArgumentParser(description="Back up and restore DSA scheduler data")
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("dump", "restore", "verify"):
        command = commands.add_parser(name)
        command.add_argument("--db", help="SQLite file instead of DSA_DATABASE_URL")
        command.add_argument("--file", required=True, type=Path, help="backup file to write or read")
        if name != "dump":
            command.add_argument("--student", action="append", help="limit to these students (repeatable)")
    args = parser.parse_args()
    store = _open(args, parser)
    if args.command == "dump":
        backup = dump(store)
        args.file.write_text(json.dumps(backup, indent=1), encoding="utf-8")
        print(json.dumps({k: backup[k] for k in ("format", "created_at", "counts", "sha256")}, indent=2))
        return
    backup = check(json.loads(args.file.read_text(encoding="utf-8")))
    if args.command == "restore":
        print(json.dumps(restore(store, backup, args.student), indent=2))
    mismatched = verify(store, backup, args.student)
    print(json.dumps({"verified_students": len(args.student or backup["students"]) - len(mismatched),
                      "mismatched_students": len(mismatched)}, indent=2))
    if mismatched:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
