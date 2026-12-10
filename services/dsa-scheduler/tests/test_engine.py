import copy
import json
from pathlib import Path
import unittest

from dsa_scheduler import generate_plan


class PlanningTests(unittest.TestCase):
    def setUp(self):
        self.request = json.loads((Path(__file__).parents[1] / "examples/request.json").read_text())

    def test_plan_respects_budgets_and_prerequisite_order(self):
        plan = generate_plan(self.request)
        self.assertTrue(plan["feasible"])
        seen = set()
        problems = {p["id"]: p for p in self.request["problems"]}
        for day in plan["days"]:
            self.assertLessEqual(day["study_minutes"] + day["revision_reserved_minutes"], day["budget_minutes"])
            for assignment in day["assignments"]:
                identity = assignment["problem_id"]
                self.assertNotIn(identity, seen)
                self.assertTrue(set(problems[identity].get("prerequisite_ids", [])) <= seen)
                seen.add(identity)

    def test_generation_is_repeatable_and_does_not_mutate_input(self):
        before = copy.deepcopy(self.request)
        self.assertEqual(generate_plan(self.request), generate_plan(self.request))
        self.assertEqual(self.request, before)

    def test_no_time_returns_missing_coverage_and_alternatives(self):
        self.request["daily_budgets"] = []
        plan = generate_plan(self.request)
        self.assertFalse(plan["feasible"])
        self.assertEqual(set(plan["uncovered_concepts"]), set(self.request["target_concepts"]))
        self.assertTrue(plan["alternatives"])

    def test_completed_problems_are_not_assigned_again(self):
        self.request["completed_problem_ids"] = ["demo:array", "demo:hash"]
        ids = [a["problem_id"] for d in generate_plan(self.request)["days"] for a in d["assignments"]]
        self.assertEqual(ids, ["demo:window"])

    def test_sheet_preserves_order_and_never_substitutes(self):
        self.request.update(mode="sheet", sheet_problem_ids=["demo:array", "demo:hash"])
        plan = generate_plan(self.request)
        ids = [a["problem_id"] for d in plan["days"] for a in d["assignments"]]
        self.assertEqual(ids, ["demo:array", "demo:hash"])

    def test_unknown_concept_is_reported_instead_of_claiming_full_coverage(self):
        self.request["target_concepts"].append("unknown_pattern")
        plan = generate_plan(self.request)
        self.assertFalse(plan["feasible"])
        self.assertIn("unknown_pattern", plan["uncovered_concepts"])

    def test_custom_mode_does_not_repeat_a_covered_concept_while_waiting_for_time(self):
        self.request["problems"].append({"id": "demo:array-alternative", "title": "Alternative",
                                         "estimated_minutes": 1, "concepts": ["array_traversal"]})
        self.request["completed_problem_ids"] = ["demo:array"]
        self.request["daily_budgets"] = [{"date": "2026-11-01", "minutes": 1},
                                           {"date": "2026-11-02", "minutes": 100}]
        plan = generate_plan(self.request)
        ids = [a["problem_id"] for d in plan["days"] for a in d["assignments"]]
        self.assertNotIn("demo:array-alternative", ids)
        self.assertTrue(plan["feasible"])

    def test_long_problem_is_not_silently_truncated(self):
        self.request["problems"][0]["estimated_minutes"] = 200
        plan = generate_plan(self.request)
        self.assertFalse(plan["feasible"])
        self.assertTrue(all(not d["assignments"] for d in plan["days"]))

    def test_rejects_invalid_inputs(self):
        cases = [
            ("timezone", "Not/AZone"), ("deadline", "2026-10-01"),
            ("start_date", "20261101"), ("seed", True), ("revision_percent", 51),
            ("completed_problem_ids", ["missing"]), ("target_concepts", []),
            ("daily_budgets", [{"date": "2026-11-01", "minutes": -1}]),
            ("daily_budgets", [{"date": "2026-11-01", "minutes": 60}] * 2),
        ]
        for field, value in cases:
            with self.subTest(field=field, value=value):
                request = copy.deepcopy(self.request)
                request[field] = value
                with self.assertRaises(ValueError):
                    generate_plan(request)

    def test_rejects_cycles_and_unknown_prerequisites(self):
        for prerequisite in ("demo:window", "missing"):
            with self.subTest(prerequisite=prerequisite):
                request = copy.deepcopy(self.request)
                request["problems"][0]["prerequisite_ids"] = [prerequisite]
                with self.assertRaises(ValueError):
                    generate_plan(request)

    def test_rejects_duplicate_problem_identities(self):
        self.request["problems"].append(copy.deepcopy(self.request["problems"][0]))
        with self.assertRaises(ValueError):
            generate_plan(self.request)

    def test_rejects_sheet_with_missing_or_late_prerequisites(self):
        self.request.update(mode="sheet", sheet_problem_ids=["demo:hash", "demo:array"])
        with self.assertRaises(ValueError):
            generate_plan(self.request)


if __name__ == "__main__":
    unittest.main()
