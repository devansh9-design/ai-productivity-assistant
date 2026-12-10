import copy
import json
from pathlib import Path
import unittest

from dsa_scheduler.adaptive import adaptive_plan, progress

ROOT = Path(__file__).parents[1]


def attempt(identity="demo:array", day="2026-10-31", outcome="solved", **updates):
    return {"problem_id": identity, "attempt_date": day, "outcome": outcome,
            "minutes": 20, "estimated_minutes": 20, "used_hint": False,
            "used_editorial": False, "recorded_order": 1, **updates}


class AdaptiveTests(unittest.TestCase):
    def setUp(self):
        self.request = json.loads((ROOT / "examples/request.json").read_text(encoding="utf-8"))

    def test_unique_progress_distinguishes_assisted_solves_and_attempts(self):
        rows = [attempt(), attempt(used_hint=True), attempt("demo:hash", used_editorial=True),
                attempt("demo:window", outcome="failed"), attempt("demo:window", outcome="skipped")]
        self.assertEqual(progress(rows), {"attempt_count": 5, "unique_solved": 2,
                                        "independently_solved": 1, "solved_problem_ids": ["demo:array", "demo:hash"]})

    def test_solved_problem_gets_specific_review_instead_of_new_practice(self):
        plan = adaptive_plan(self.request, [attempt()])
        rows = [s for s in plan["sessions"] if s["problem_id"] == "demo:array"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["kind"], "revision")
        self.assertEqual(rows[0]["due_date"], "2026-11-01")
        self.assertLessEqual(rows[0]["due_date"], rows[0]["date"])

    def test_assistance_resets_spacing_and_same_day_repeats_do_not_extend_it(self):
        rows = [attempt(day="2026-10-29"), attempt(day="2026-10-30", recorded_order=2),
                attempt(day="2026-10-31", recorded_order=3, used_editorial=True)]
        plan = adaptive_plan(self.request, rows)
        review = next(s for s in plan["sessions"] if s["kind"] == "revision")
        self.assertEqual(review["due_date"], "2026-11-01")
        plan = adaptive_plan(self.request, [attempt(recorded_order=n) for n in range(3)])
        review = next(s for s in plan["sessions"] if s["kind"] == "revision")
        self.assertEqual(review["due_date"], "2026-11-01")
        self.assertEqual(plan["calibration_samples"], 1)

    def test_estimates_need_three_distinct_independent_problems(self):
        rows = [attempt(identity, minutes=40, recorded_order=n) for n, identity in enumerate(
            ["demo:array", "demo:hash", "demo:window"])]
        plan = adaptive_plan(self.request, rows)
        self.assertEqual(plan["duration_factor"], 2)
        self.assertEqual(plan["calibration_samples"], 3)
        self.assertEqual(adaptive_plan(self.request, rows[:2])["duration_factor"], 1)
        self.assertEqual(adaptive_plan(self.request, [{**r, "used_hint": True} for r in rows])["duration_factor"], 1)

    def test_failed_retry_precedes_dependent_practice_and_uses_full_estimate(self):
        self.request["daily_budgets"] = [{"date": "2026-11-01", "minutes": 120}]
        plan = adaptive_plan(self.request, [attempt(outcome="failed")])
        retry = next(s for s in plan["sessions"] if s["kind"] == "retry")
        self.assertEqual(retry["estimated_minutes"], 20)
        self.assertEqual([s["problem_id"] for s in plan["sessions"]], ["demo:array", "demo:hash", "demo:window"])
        self.assertEqual(plan["sessions"][0]["kind"], "retry")

    def test_calibration_uses_original_baselines_and_excludes_review_attempts(self):
        rows = [attempt(identity, minutes=40, estimated_minutes=40, recorded_order=n,
                        calibration={"baseline_minutes": 20, "session_kind": "practice"})
                for n, identity in enumerate(["demo:array", "demo:hash", "demo:window"])]
        self.assertEqual(adaptive_plan(self.request, rows)["duration_factor"], 2)
        reviews = [{**row, "calibration": {"baseline_minutes": 20, "session_kind": "revision"}} for row in rows]
        self.assertEqual(adaptive_plan(self.request, reviews)["calibration_samples"], 0)

    def test_future_retry_does_not_unlock_dependents_early(self):
        rows = [attempt(day="2026-11-01", outcome="failed")]
        self.request["daily_budgets"] = [{"date": "2026-11-01", "minutes": 10}, {"date": "2026-11-02", "minutes": 120}]
        plan = adaptive_plan(self.request, rows)
        retry = next(s for s in plan["sessions"] if s["kind"] == "retry")
        self.assertEqual(retry["date"], "2026-11-02")
        self.assertTrue(all(s["date"] >= retry["date"] for s in plan["sessions"] if s["problem_id"] != "demo:array"))

    def test_failed_review_of_previously_solved_problem_gets_full_retry(self):
        rows = [attempt(day="2026-10-29"), attempt(day="2026-10-31", outcome="failed", recorded_order=2)]
        plan = adaptive_plan(self.request, rows)
        retry = next(s for s in plan["sessions"] if s["problem_id"] == "demo:array")
        self.assertEqual(retry["kind"], "retry")
        self.assertEqual(retry["estimated_minutes"], 20)
        self.assertEqual(plan["progress"]["unique_solved"], 1)

    def test_confirmed_work_is_fixed_and_budget_conflicts_are_visible(self):
        locked = [{"session_id": "fixed", "problem_id": "demo:array", "title": "Fixed", "date": "2026-11-02",
                   "estimated_minutes": 55, "kind": "practice", "locked": True}]
        before = copy.deepcopy((self.request, locked))
        plan = adaptive_plan(self.request, [], locked)
        self.assertEqual(next(s for s in plan["sessions"] if s["session_id"] == "fixed"), locked[0])
        self.assertTrue(plan["locked_budget_conflicts"])
        self.assertFalse(plan["feasible"])
        self.assertEqual((self.request, locked), before)

    def test_confirmed_retry_is_not_duplicated_as_new_practice(self):
        locked = [{"session_id": "retry", "problem_id": "demo:array", "title": "Retry", "date": "2026-11-02",
                   "estimated_minutes": 20, "kind": "retry", "locked": True}]
        plan = adaptive_plan(self.request, [attempt(outcome="failed")], locked)
        self.assertEqual(sum(s["problem_id"] == "demo:array" for s in plan["sessions"]), 1)
        self.assertTrue(all(s["date"] >= "2026-11-02" for s in plan["sessions"] if s["problem_id"] != "demo:array"))

    def test_missed_past_confirmed_practice_returns_to_remaining_work(self):
        missed = [{"session_id": "past", "problem_id": "demo:array", "title": "Missed", "date": "2026-10-31",
                   "estimated_minutes": 20, "kind": "practice", "locked": True}]
        plan = adaptive_plan(self.request, [], missed)
        self.assertTrue(any(s["problem_id"] == "demo:array" and not s["locked"] for s in plan["sessions"]))

    def test_small_budget_leaves_due_review_pending_instead_of_overbooking(self):
        self.request["daily_budgets"] = [{"date": "2026-11-01", "minutes": 1}]
        plan = adaptive_plan(self.request, [attempt()])
        self.assertTrue(plan["pending_reviews"])
        self.assertFalse(plan["feasible"])
        self.assertTrue(all(d["assigned_minutes"] <= d["budget_minutes"] for d in plan["daily_totals"]))

    def test_skipped_attempt_does_not_erase_review_and_future_history_is_ignored(self):
        rows = [attempt(day="2026-10-30"), attempt(day="2026-10-31", outcome="skipped", recorded_order=2),
                attempt("demo:hash", day="2026-11-03", recorded_order=3)]
        plan = adaptive_plan(self.request, rows)
        review = next(s for s in plan["sessions"] if s["kind"] == "revision")
        self.assertEqual(review["due_date"], "2026-10-31")
        self.assertEqual(plan["progress"]["unique_solved"], 1)


if __name__ == "__main__":
    unittest.main()
