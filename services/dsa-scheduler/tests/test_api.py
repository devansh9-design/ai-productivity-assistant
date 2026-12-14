import json
from importlib.util import find_spec
from pathlib import Path
import unittest
from tempfile import TemporaryDirectory

if find_spec("fastapi") is None or find_spec("httpx") is None:
    raise unittest.SkipTest("Install the api and test extras to run HTTP adapter tests")

from fastapi.testclient import TestClient
from dsa_scheduler.api import create_app, MAX_BODY_BYTES
from support import store, URL as support_url

from dsa_scheduler import generate_plan
from dsa_scheduler.catalogue import prepare_request
from dsa_scheduler.sheets import generate_sheet_plan

ROOT = Path(__file__).parents[1]
KEY = "local-api-test-key-with-32-characters"


def load(relative):
    return json.loads((ROOT / relative).read_text(encoding="utf-8"))


class APITests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = TemporaryDirectory()
        cls.app = create_app(data_dir=ROOT / "data", api_key=KEY, **store(Path(cls.temp.name) / "history.sqlite"))
        cls.client = TestClient(cls.app)
        cls.headers = {"Authorization": f"Bearer {KEY}"}

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def test_health_and_fail_closed_without_key(self):
        client = TestClient(create_app(data_dir=ROOT / "data", api_key="", **store(Path(self.temp.name) / "disabled.sqlite")))
        self.assertEqual(client.get("/health").json(), {"status": "ok", "planning_configured": False,
                                                     "storage": "postgres" if support_url else "sqlite"})
        self.assertEqual(client.get("/v1/sheets").status_code, 503)
        with self.assertRaisesRegex(ValueError, "32 characters"):
            create_app(data_dir=ROOT / "data", api_key="short")

    def test_all_planning_routes_require_a_valid_token(self):
        for path, example in (("/v1/plans", "examples/request.json"),
                              ("/v1/plans/leetcode", "examples/leetcode-request.json"),
                              ("/v1/plans/sheet", "examples/sheet-request.json")):
            for headers in ({}, {"Authorization": "Bearer incorrect"}, {"Authorization": "Basic ignored"}):
                with self.subTest(path=path, headers=headers):
                    self.assertEqual(self.client.post(path, json=load(example), headers=headers).status_code, 401)

    def test_raw_api_matches_cli_core_and_is_repeatable(self):
        request = load("examples/request.json")
        response = self.client.post("/v1/plans", json=request, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json(), generate_plan(request))
        self.assertEqual(response.json(), self.client.post("/v1/plans", json=request, headers=self.headers).json())

    def test_leetcode_api_matches_catalogue_adapter(self):
        request = load("examples/leetcode-request.json")
        response = self.client.post("/v1/plans/leetcode", json=request, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json(), generate_plan(prepare_request(request, load("data/leetcode-catalogue.json"), load("data/curation.json"))))

    def test_sheet_api_preserves_subset_scope(self):
        request = load("examples/sheet-request.json")
        response = self.client.post("/v1/plans/sheet", json=request, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json(), generate_sheet_plan(request, load("data/sheets/competitive-programming-roadmap.json")))
        self.assertEqual(response.json()["source_sheet_scope"]["scope"], "explicit_subset")

    def test_sheet_summaries_have_pinned_versions(self):
        response = self.client.get("/v1/sheets", headers=self.headers)
        self.assertEqual(response.status_code, 200)
        self.assertEqual({s["sheet_id"] for s in response.json()}, {"striver-a2z", "love-babbar-450", "competitive-programming-roadmap"})
        self.assertTrue(all(s["entry_count"] > 0 and s["version"] for s in response.json()))

    def test_strict_types_extra_fields_and_window_bounds(self):
        original = load("examples/request.json")
        for updates in ({"seed": True}, {"seed": "42"}, {"seed": 1.5},
                        {"timezone": "invalid/zone"}, {"deadline": "2028-01-01"},
                        {"deadline": "2026-10-01"}, {"start_date": "2026-02-30"},
                        {"filesystem_path": "should-not-be-accepted"},
                        {"daily_budgets": [{"date": "2026-11-01", "minutes": 60}] * 367}):
            request = {**original, **updates}
            with self.subTest(updates=updates):
                response = self.client.post("/v1/plans", json=request, headers=self.headers)
                self.assertEqual(response.status_code, 422, response.text)
                self.assertNotIn('"input":', response.text)

    def test_semantic_errors_are_422_and_infeasibility_is_a_200_proposal(self):
        request = load("examples/request.json")
        request["problems"][0]["prerequisite_ids"] = ["missing"]
        response = self.client.post("/v1/plans", json=request, headers=self.headers)
        self.assertEqual(response.status_code, 422)
        self.assertIn("unknown prerequisites", response.json()["detail"])
        request = load("examples/request.json")
        request["daily_budgets"] = []
        response = self.client.post("/v1/plans", json=request, headers=self.headers)
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["feasible"])
        self.assertTrue(response.json()["alternatives"])

    def test_unknown_sheet_unknown_membership_and_missing_estimates(self):
        request = load("examples/sheet-request.json")
        for updates in ({"sheet_id": "../../etc/passwd"}, {"selected_entry_ids": ["unknown"]}, {"estimates": {}}):
            response = self.client.post("/v1/plans/sheet", json={**request, **updates}, headers=self.headers)
            self.assertEqual(response.status_code, 422, response.text)

    def test_known_premium_and_unknown_access_are_not_silently_skipped(self):
        request = load("examples/sheet-request.json")
        # The roadmap's unknown-access problems are dead links, which are left out,
        # so use one of Striver's trial items for the unknown-access case.
        striver = load("data/sheets/striver-a2z.json")
        problem = next(p for p in striver["problems"] if p["paid_only"] is None and p["id"] not in striver["not_found"])
        entry = next(e for e in striver["entries"] if e["problem_id"] == problem["id"])
        request.update(sheet_id="striver-a2z", selected_entry_ids=[entry["entry_id"]], estimates={problem["id"]: 25})
        response = self.client.post("/v1/plans/sheet", json=request, headers=self.headers)
        self.assertEqual(response.status_code, 422)
        self.assertIn("unknown", response.json()["detail"])
        response = self.client.post("/v1/plans/sheet", json={**request, "include_unknown_access": True}, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.text)
        sheet = load("data/sheets/competitive-programming-roadmap.json")
        request["sheet_id"] = sheet["sheet_id"]
        premium = next(p for p in sheet["problems"] if p["paid_only"] is True)
        entry = next(e for e in sheet["entries"] if e["problem_id"] == premium["id"])
        request.update(selected_entry_ids=[entry["entry_id"]], estimates={premium["id"]: 25})
        response = self.client.post("/v1/plans/sheet", json=request, headers=self.headers)
        self.assertEqual(response.status_code, 422)
        self.assertIn("premium", response.json()["detail"])
        self.assertEqual(self.client.post("/v1/plans/sheet", json={**request, "include_paid": True}, headers=self.headers).status_code, 200)

    def test_sheet_entries_report_access_and_hide_dead_links(self):
        for sheet_id in ("striver-a2z", "love-babbar-450"):
            sheet = load(f"data/sheets/{sheet_id}.json")
            access = {p["id"]: p["paid_only"] for p in sheet["problems"]}
            response = self.client.get(f"/v1/sheets/{sheet_id}/entries", headers=self.headers)
            self.assertEqual(response.status_code, 200, response.text)
            entries = response.json()["entries"]
            self.assertTrue(entries)
            for entry in entries:
                self.assertEqual(entry["paid_only"], access[entry["problem_id"]])
                self.assertNotIn(entry["problem_id"], sheet["not_found"])
        striver = self.client.get("/v1/sheets/striver-a2z/entries", headers=self.headers).json()["entries"]
        self.assertIn(True, {e["paid_only"] for e in striver})
        babbar = load("data/sheets/love-babbar-450.json")
        listed = {e["problem_id"] for e in self.client.get("/v1/sheets/love-babbar-450/entries", headers=self.headers).json()["entries"]}
        self.assertTrue(set(babbar["not_found"]) and not set(babbar["not_found"]) & listed)

    def test_actual_body_size_limit_including_chunked_requests(self):
        headers = {**self.headers, "Content-Type": "application/json"}
        response = self.client.post("/v1/plans", content=b" " * (MAX_BODY_BYTES + 1), headers=headers)
        self.assertEqual(response.status_code, 413)
        def chunks():
            yield b" " * (MAX_BODY_BYTES // 2)
            yield b" " * (MAX_BODY_BYTES // 2 + 1)
        self.assertEqual(self.client.post("/v1/plans", content=chunks(), headers=headers).status_code, 413)

    def test_untrusted_host_is_rejected(self):
        response = self.client.get("/health", headers={"host": "untrusted.example"})
        self.assertEqual(response.status_code, 400)

    def test_openapi_exposes_typed_contracts_and_bearer_auth(self):
        schema = self.client.get("/openapi.json").json()
        self.assertIn("PlanRequest", schema["components"]["schemas"])
        self.assertIn("PlanResponse", schema["components"]["schemas"])
        self.assertEqual(schema["components"]["securitySchemes"]["HTTPBearer"]["scheme"], "bearer")
        self.assertEqual(schema["paths"]["/v1/plans"]["post"]["security"], [{"HTTPBearer": []}])

    def test_openapi_snapshot_matches_running_contract(self):
        self.assertEqual(load("docs/openapi.json"), self.app.openapi())


if __name__ == "__main__":
    unittest.main()
