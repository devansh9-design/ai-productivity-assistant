from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from dsa_scheduler.history import Conflict, History
import support


def record(identity="a", **updates):
    return {"attempt_id": identity, "problem_id": "leetcode:1", "goal_id": "goal", "attempt_date": "2026-10-01",
            "minutes": 25, "estimated_minutes": 25, "outcome": "solved", "used_hint": False,
            "used_editorial": False, **updates}


def proposal():
    return {"sessions": [{"problem_id": "leetcode:1", "date": "2026-11-01", "kind": "practice",
                          "estimated_minutes": 25, "title": "Two Sum", "locked": False}], "locked_budget_conflicts": []}


class HistoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.store = History(Path(self.temp.name) / "history.sqlite")

    def tearDown(self):
        self.temp.cleanup()

    def reopen(self):
        return History(self.store.path)

    def test_idempotent_attempt_and_conflicting_payload(self):
        self.store.record("alice", record())
        self.store.record("alice", record())
        self.assertEqual(len(self.store.attempts("alice")), 1)
        with self.assertRaises(Conflict):
            self.store.record("alice", record(minutes=30))
        self.assertEqual(self.store.attempts("alice")[0]["minutes"], 25)

    def test_persistence_and_student_isolation(self):
        self.store.record("alice", record())
        reopened = self.reopen()
        self.assertEqual(len(reopened.attempts("alice")), 1)
        self.assertEqual(reopened.attempts("bob"), [])
        reopened.record("bob", record())
        self.assertEqual(len(reopened.attempts("bob")), 1)

    def test_save_does_not_mutate_and_repeats_get_same_proposal(self):
        plan = proposal()
        before = deepcopy(plan)
        first = self.store.save("alice", "goal", {}, plan, 0)
        second = self.store.save("alice", "goal", {}, plan, 0)
        self.assertEqual(first, second)
        self.assertEqual(plan, before)

    def test_confirmation_is_idempotent_and_not_visible_to_other_student(self):
        draft = self.store.save("alice", "goal", {}, proposal(), 0)
        self.assertEqual(self.store.locked("alice"), [])
        first = self.store.confirm("alice", draft["proposal_id"])
        self.assertEqual(first, self.store.confirm("alice", draft["proposal_id"]))
        self.assertEqual(self.store.version("alice", "goal"), 1)
        self.assertEqual(len(self.store.locked("alice")), 1)
        self.assertTrue(self.store.locked("alice")[0]["locked"])
        with self.assertRaises(LookupError):
            self.store.confirm("bob", draft["proposal_id"])

    def test_stale_goal_version_and_changed_history_require_regeneration(self):
        draft = self.store.save("alice", "goal", {}, proposal(), 0)
        self.store.record("alice", record())
        with self.assertRaisesRegex(Conflict, "history changed"):
            self.store.confirm("alice", draft["proposal_id"])
        order = self.store.attempts("alice")[-1]["recorded_order"]
        fresh = self.store.save("alice", "goal", {}, proposal(), 0, order)
        self.assertNotEqual(draft["proposal_id"], fresh["proposal_id"])
        self.store.confirm("alice", fresh["proposal_id"])
        with self.assertRaisesRegex(Conflict, "newer plan"):
            self.store.confirm("alice", draft["proposal_id"])

    def test_budget_conflict_cannot_be_confirmed(self):
        plan = proposal()
        plan["locked_budget_conflicts"] = [{"date": "2026-11-01", "locked_minutes": 25, "budget_minutes": 0}]
        draft = self.store.save("alice", "goal", {}, plan, 0)
        with self.assertRaisesRegex(Conflict, "budget conflict"):
            self.store.confirm("alice", draft["proposal_id"])
        self.assertEqual(self.store.version("alice", "goal"), 0)

    def test_parallel_duplicate_attempts_and_quota_are_atomic(self):
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(lambda _: self.store.record("alice", record()), range(8)))
        self.assertEqual(len(self.store.attempts("alice")), 1)
        with ThreadPoolExecutor(max_workers=4) as pool:
            allowed = list(pool.map(lambda _: self.store.consume("alice", 3, "2026-11-01"), range(8)))
        self.assertEqual(sum(allowed), 3)

    def test_export_includes_confirmation_and_delete_keeps_other_student(self):
        for student in ("alice", "bob"):
            self.store.record(student, record())
        order = self.store.attempts("alice")[-1]["recorded_order"]
        draft = self.store.save("alice", "goal", {}, proposal(), 0, order)
        self.store.confirm("alice", draft["proposal_id"])
        self.assertTrue(self.store.export("alice")["proposals"][0]["confirmed"])
        self.store.delete("alice")
        self.assertEqual(self.store.export("alice"), {"attempts": [], "proposals": [], "session_changes": []})
        self.assertEqual(self.store.version("alice", "goal"), 0)
        self.assertEqual(len(self.store.attempts("bob")), 1)

    def test_students_lists_everyone_with_data_once(self):
        self.store.record("alice", record())
        self.store.record("alice", record("b"))
        self.store.save("bob", "goal", {}, proposal(), 0, 0)  # a draft alone counts
        # The Postgres test database is shared with other tests, so check membership.
        students = self.store.students()
        self.assertLessEqual({"alice", "bob"}, set(students))
        self.assertEqual(len(students), len(set(students)))
        self.store.delete("alice")
        self.assertNotIn("alice", self.store.students())


@unittest.skipUnless(support.URL, "Set DSA_TEST_DATABASE_URL to run the history tests on Postgres")
class PostgresHistoryTests(HistoryTests):
    """The same behaviour on Postgres, through the dsa schema and its role."""

    def setUp(self):
        self.temp = TemporaryDirectory()
        self.store = support.postgres()
        with self.store.transaction() as db:
            for table in ("attempts", "proposals", "versions", "session_changes", "quota"):
                db.run(f"delete from {table} where {'subject' if table == 'quota' else 'student'} in ('alice','bob')")

    def reopen(self):
        from dsa_scheduler.history import PostgresHistory
        other = PostgresHistory(support.URL, max_size=1)
        self.addCleanup(other.close)
        return other


if __name__ == "__main__":
    unittest.main()
