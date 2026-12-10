import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from dsa_scheduler.history import History
from dsa_scheduler.pilot import evaluate, pool, simulate

ROOT = Path(__file__).parents[1]


def session(sid, day, kind="practice", minutes=40):
    return {"session_id": sid, "date": day, "kind": kind, "problem_id": f"p-{sid}", "estimated_minutes": minutes}


def attempt(sid, outcome, minutes, estimate=40, order=1, day="2027-01-04", hint=False, kind=None):
    record = {"attempt_id": f"a-{sid}-{order}", "problem_id": f"p-{sid}", "session_id": sid, "outcome": outcome,
              "minutes": minutes, "estimated_minutes": estimate, "used_hint": hint, "used_editorial": False,
              "attempt_date": day, "recorded_order": order}
    if kind:
        record["calibration"] = {"session_kind": kind, "baseline_minutes": estimate}
    return record


class EvaluateTests(unittest.TestCase):
    def test_counts_due_sessions_outcomes_errors_and_review_load(self):
        sessions = [session("s1", "2027-01-04"), session("s2", "2027-01-05"), session("s3", "2027-01-06"),
                    session("r1", "2027-01-06", "revision", 20), session("later", "2027-01-09")]
        attempts = [attempt("s1", "solved", 40, order=1),
                    attempt("s2", "failed", 80, order=2, day="2027-01-05"),
                    attempt("s2", "solved", 60, order=3, day="2027-01-05", hint=True),
                    attempt("r1", "solved", 30, estimate=20, order=4, day="2027-01-06", kind="revision")]
        report = evaluate(attempts, sessions, "2027-01-07")
        self.assertEqual(report["sessions_due"], 4)  # "later" is not due yet
        self.assertEqual({k: report["completion"][k] for k in ("solved", "failed", "skipped", "missed")},
                         {"solved": 3, "failed": 0, "skipped": 0, "missed": 1})  # latest attempt per session wins
        self.assertEqual(report["completion"]["solved_rate"], 0.75)
        self.assertEqual(report["completion"]["by_kind"]["revision"], {"due": 1, "solved": 1})
        practice = report["prediction"]["practice"]
        self.assertEqual(practice["samples"], 3)  # ratios 1.0, 2.0, 1.5
        self.assertEqual(practice["median_actual_to_estimate"], 1.5)
        self.assertEqual(practice["median_absolute_error"], 0.5)
        self.assertEqual(practice["within_25_percent"], 0.33)
        self.assertEqual(report["prediction"]["reviews"]["median_actual_to_estimate"], 1.5)
        self.assertEqual(report["revision_load"]["review_minutes_share"], round(30 / 210, 2))
        self.assertEqual(report["assistance"]["with_hint_or_editorial"], 0.33)  # 1 of 3 solves
        self.assertEqual(report["progress"]["unique_solved"], 3)
        self.assertIn("not a measure of mastery", report["note"])

    def test_empty_history_and_pooling_hide_identities(self):
        empty = evaluate([], [], "2027-01-01")
        self.assertIsNone(empty["completion"]["solved_rate"])
        self.assertIsNone(empty["prediction"]["practice"]["median_absolute_error"])
        full = evaluate([attempt("s1", "solved", 40)], [session("s1", "2027-01-04")], "2027-01-05")
        pooled = pool([empty, full])
        self.assertEqual(pooled["students"], 2)
        self.assertEqual(pooled["mean_solved_rate"], 1.0)  # students without due sessions are left out
        self.assertNotIn("student", json.dumps(pooled).replace("students", ""))


class SimulationTests(unittest.TestCase):
    def test_simulation_is_reproducible_and_uses_the_real_planner(self):
        first, second = simulate("on_track", weeks=2, seed=3), simulate("on_track", weeks=2, seed=3)
        self.assertEqual(first, second)
        self.assertEqual(first["sessions_due"], 14)
        self.assertEqual(len(first["simulation"]["duration_factor_by_week"]), 2)
        self.assertNotEqual(first, simulate("on_track", weeks=2, seed=4))

    def test_estimates_follow_a_fast_student(self):
        report = simulate("fast", weeks=3, seed=1)
        self.assertLess(report["simulation"]["duration_factor_by_week"][-1], 0.85)

    def test_a_budget_drop_cancels_confirmed_sessions_that_no_longer_fit(self):
        with tempfile.TemporaryDirectory() as folder:
            store = History(Path(folder) / "pilot.sqlite3")
            report = simulate("shrinking_budget", weeks=4, seed=1, store=store)
            student = store.students()[0]
            self.assertGreater(report["simulation"]["sessions_cancelled"], 0)
            cancelled = [c for c in store.changes(student) if c["confirmed"] and c["action"] == "cancel"]
            self.assertEqual(len(cancelled), report["simulation"]["sessions_cancelled"])
            self.assertTrue(all(c["session"]["date"] >= "2027-01-18" for c in cancelled))

    def test_missed_weekends_leave_sessions_missed(self):
        report = simulate("misses_weekends", weeks=2, seed=1)
        self.assertGreaterEqual(report["completion"]["missed"], 4)


class ReportCommandTests(unittest.TestCase):
    def test_report_reads_a_store_and_numbers_students(self):
        with tempfile.TemporaryDirectory() as folder:
            db = Path(folder) / "pilot.sqlite3"
            store = History(db)
            simulate("on_track", weeks=1, seed=1, store=store)
            simulate("fast", weeks=1, seed=1, store=store)
            self.assertEqual(len(store.students()), 2)
            output = subprocess.run([sys.executable, "-m", "dsa_scheduler.pilot", "report", "--as-of", "2027-01-11",
                                     "--db", str(db)], capture_output=True, text=True, check=True,
                                    cwd=ROOT, env={**__import__("os").environ, "PYTHONPATH": str(ROOT / "src")})
            report = json.loads(output.stdout)
            self.assertEqual(report["pooled"]["students"], 2)
            self.assertEqual([s["student"] for s in report["students"]], [1, 2])
            self.assertNotIn("pilot-", output.stdout)  # internal student ids never appear


if __name__ == "__main__":
    unittest.main()
