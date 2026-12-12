import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from uuid import uuid4

from dsa_scheduler.backup import dump, restore, verify
from dsa_scheduler.history import History
from dsa_scheduler.pilot import simulate
import support

ROOT = Path(__file__).parents[1]


def populated(path):
    """A store with realistic data: attempts, confirmed plans, drafts and cancelled sessions."""
    store = History(path)
    simulate("shrinking_budget", weeks=4, seed=1, store=store)
    simulate("on_track", weeks=1, seed=2, store=store)
    return store


class BackupTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.source = populated(Path(self.folder.name) / "source.sqlite3")
        self.backup = dump(self.source)

    def fresh(self, name="target"):
        return History(Path(self.folder.name) / f"{name}.sqlite3")

    def test_round_trip_restores_what_the_scheduler_serves(self):
        self.assertEqual(len(self.backup["students"]), 2)
        self.assertGreater(self.backup["counts"]["session_changes"], 0)
        target = self.fresh()
        result = restore(target, self.backup)
        self.assertEqual(result["rows"]["attempts"], self.backup["counts"]["attempts"])
        self.assertEqual(verify(target, self.backup), [])
        self.assertEqual(verify(self.source, self.backup), [])
        again = dump(target)["tables"]
        for name in ("proposals", "versions", "session_changes"):
            self.assertEqual(again[name], self.backup["tables"][name])
        strip = lambda rows: [{k: v for k, v in r.items() if k != "seq"} for r in rows]
        self.assertEqual(strip(again["attempts"]), strip(self.backup["tables"]["attempts"]))
        self.assertEqual(again["quota"], [])  # rate-limit counters are not restored

    def test_a_restored_student_can_keep_planning(self):
        target = self.fresh()
        restore(target, self.backup)
        student = self.backup["students"][0]
        goal = target.locked(student)[0]["goal_id"]
        order = max(a["recorded_order"] for a in target.attempts(student))
        draft = target.save(student, goal, {"after": "restore"}, {"sessions": [], "locked_budget_conflicts": []},
                            target.version(student, goal), order)
        self.assertTrue(target.confirm(student, draft["proposal_id"])["confirmed"])

    def test_never_overwrites_and_restores_nothing_on_refusal(self):
        target = self.fresh()
        first, second = self.backup["students"]
        restore(target, self.backup, [first])
        self.assertEqual(verify(target, self.backup, [first]), [])
        self.assertEqual(target.attempts(second), [])
        before = dump(target)["tables"]
        with self.assertRaisesRegex(ValueError, "already holds data"):
            restore(target, self.backup)  # the second student is new, but the first exists
        self.assertEqual(dump(target)["tables"], before)
        restore(target, self.backup, [second])
        self.assertEqual(verify(target, self.backup), [])

    def test_damaged_or_foreign_files_are_rejected(self):
        damaged = json.loads(json.dumps(self.backup))
        damaged["tables"]["attempts"][0]["payload"] = damaged["tables"]["attempts"][0]["payload"].replace("solved", "failed", 1)
        with self.assertRaisesRegex(ValueError, "checksum"):
            restore(self.fresh(), damaged)
        with self.assertRaisesRegex(ValueError, "not a"):
            restore(self.fresh("other"), {**self.backup, "format": "something-else"})
        with self.assertRaisesRegex(ValueError, "not in this backup"):
            restore(self.fresh("third"), self.backup, ["nobody"])

    def test_verify_notices_lost_or_changed_data(self):
        target = self.fresh()
        restore(target, self.backup)
        student = self.backup["students"][0]
        with target.transaction() as db:
            db.run("delete from attempts where seq=(select max(seq) from attempts where student=?)", (student,))
        self.assertEqual(verify(target, self.backup), [student])

    def test_command_line_round_trip(self):
        file = Path(self.folder.name) / "backup.json"
        env = {**os.environ, "PYTHONPATH": str(ROOT / "src")}
        env.pop("DSA_DATABASE_URL", None)

        def run(*args):
            return subprocess.run([sys.executable, "-m", "dsa_scheduler.backup", *args], capture_output=True,
                                  text=True, cwd=ROOT, env=env)

        made = run("dump", "--db", str(self.source.path), "--file", str(file))
        self.assertEqual(made.returncode, 0, made.stderr)
        target = Path(self.folder.name) / "cli.sqlite3"
        restored = run("restore", "--db", str(target), "--file", str(file))
        self.assertEqual(restored.returncode, 0, restored.stderr)
        self.assertIn('"mismatched_students": 0', restored.stdout)
        self.assertNotEqual(run("restore", "--db", str(target), "--file", str(file)).returncode, 0)


@unittest.skipUnless(support.URL, "Set DSA_TEST_DATABASE_URL to run the backup tests on Postgres")
class PostgresBackupTests(unittest.TestCase):
    """Dump and restore on Postgres, as the dsa_scheduler role."""

    def test_postgres_dump_restore_and_verify(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        source = populated(Path(folder.name) / "source.sqlite3")
        backup = dump(source)
        # Restore under fresh student names, since the test database is shared.
        names = {s: f"restore-{uuid4()}" for s in backup["students"]}
        for rows in backup["tables"].values():
            for row in rows:
                if "student" in row:
                    row["student"] = names[row["student"]]
        backup["students"] = sorted(names.values())
        from dsa_scheduler.backup import checksum
        backup["sha256"] = checksum(backup["tables"])
        store = support.postgres()
        self.addCleanup(lambda: [store.delete(s) for s in backup["students"]])
        restore(store, backup)
        self.assertEqual(verify(store, backup), [])
        again = dump(store)
        # Rows are dumped in student order, and the renamed students sort differently
        # from the originals, so compare the rows without depending on their order.
        def rows(table):
            return sorted(table, key=lambda r: json.dumps(r, sort_keys=True))
        for name in ("proposals", "versions", "session_changes"):
            mine = [r for r in again["tables"][name] if r["student"] in names.values()]
            self.assertEqual(rows(mine), rows(backup["tables"][name]))
        with self.assertRaisesRegex(ValueError, "already holds data"):
            restore(store, backup)


if __name__ == "__main__":
    unittest.main()
