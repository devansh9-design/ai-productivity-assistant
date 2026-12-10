from datetime import datetime, timedelta
from importlib.util import find_spec
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from uuid import uuid4
from zoneinfo import ZoneInfo

if find_spec("fastapi") is None or find_spec("httpx") is None:
    raise unittest.SkipTest("Install the api and test extras for HTTP tests")

from fastapi.testclient import TestClient
from dsa_scheduler.api import create_app
from support import store

ROOT = Path(__file__).parents[1]
KEY = "local-study-api-test-key-32-characters"


class StudyAPITests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.path = Path(self.temp.name) / "history.sqlite"
        self.client = TestClient(create_app(data_dir=ROOT / "data", api_key=KEY, **store(self.path)))
        self.headers = {"Authorization": f"Bearer {KEY}", "X-Student-ID": str(uuid4())}
        self.goal = str(uuid4())
        self.today = datetime.now(ZoneInfo("Asia/Kolkata")).date()

    def tearDown(self):
        self.temp.cleanup()

    def request(self, **updates):
        return {"goal_id": self.goal, "sheet_id": "custom-leetcode-starter", "level": "intermediate",
                "timezone": "Asia/Kolkata", "start_date": self.today.isoformat(),
                "deadline": (self.today + timedelta(days=3)).isoformat(), "target_concepts": ["hash_complement_lookup"],
                "daily_budgets": [{"date": (self.today + timedelta(days=i)).isoformat(), "minutes": 60} for i in range(4)],
                **updates}

    def attempt(self, **updates):
        return {"attempt_id": str(uuid4()), "goal_id": self.goal, "problem_id": "leetcode:1",
                "attempt_date": (self.today - timedelta(days=1)).isoformat(), "timezone": "Asia/Kolkata",
                "outcome": "solved", "minutes": 25, "estimated_minutes": 25,
                "used_hint": False, "used_editorial": False, **updates}

    def post(self, path, data):
        return self.client.post(path, json=data, headers=self.headers)

    def test_attempt_to_revision_to_confirmation_and_restart(self):
        attempt = self.attempt(used_editorial=True)
        self.assertEqual(self.post("/v1/attempts", attempt).status_code, 200)
        self.assertEqual(self.post("/v1/attempts", attempt).status_code, 200)
        stats = self.client.get("/v1/progress", headers=self.headers).json()["progress"]
        self.assertEqual(stats["unique_solved"], 1)
        self.assertEqual(stats["independently_solved"], 0)
        self.assertEqual(stats["attempt_count"], 1)
        response = self.post("/v1/proposals", self.request())
        self.assertEqual(response.status_code, 200, response.text)
        draft = response.json()
        self.assertTrue(any(s["kind"] == "revision" and s["problem_id"] == "leetcode:1" for s in draft["plan"]["sessions"]))
        url = f"/v1/proposals/{draft['proposal_id']}/confirm"
        first = self.post(url, {})
        self.assertEqual(first.status_code, 200, first.text)
        self.assertTrue(first.json()["confirmed"])
        self.assertEqual(self.post(url, {}).json(), first.json())
        reopened = TestClient(create_app(data_dir=ROOT / "data", api_key=KEY, **store(self.path)))
        sessions = reopened.get(f"/v1/sessions?day={self.today.isoformat()}", headers=self.headers).json()["sessions"]
        self.assertTrue(sessions)
        replan = self.post("/v1/proposals", self.request())
        self.assertEqual(replan.status_code, 200, replan.text)
        self.assertEqual(replan.json()["plan"]["sessions"][0]["session_id"], sessions[0]["session_id"])
        self.assertTrue(replan.json()["plan"]["sessions"][0]["locked"])

    def test_student_isolation_and_header_requirement(self):
        self.assertEqual(self.client.get("/v1/progress", headers={"Authorization": f"Bearer {KEY}"}).status_code, 422)
        self.post("/v1/attempts", self.attempt())
        other = {**self.headers, "X-Student-ID": str(uuid4())}
        self.assertEqual(self.client.get("/v1/progress", headers=other).json()["attempts"], [])
        draft = self.post("/v1/proposals", self.request()).json()
        self.assertEqual(self.client.post(f"/v1/proposals/{draft['proposal_id']}/confirm", json={}, headers=other).status_code, 404)

    def test_attempt_ids_canonicalize_and_conflicting_retry_returns_409(self):
        attempt = self.attempt()
        self.assertEqual(self.post("/v1/attempts", attempt).status_code, 200)
        upper = {**attempt, "attempt_id": attempt["attempt_id"].upper(), "goal_id": self.goal.upper()}
        self.assertEqual(self.post("/v1/attempts", upper).status_code, 200)
        self.assertEqual(self.post("/v1/attempts", {**attempt, "minutes": 30}).status_code, 409)
        invalid = [self.attempt(minutes=0), self.attempt(attempt_date=(self.today + timedelta(days=1)).isoformat()),
                   self.attempt(session_id=str(uuid4())), self.attempt(problem_id="unknown")]
        for row in invalid:
            with self.subTest(row=row):
                self.assertEqual(self.post("/v1/attempts", row).status_code, 422)

    def test_session_attempt_uses_confirmed_estimate_and_matches_assignment(self):
        draft = self.post("/v1/proposals", self.request()).json()
        self.post(f"/v1/proposals/{draft['proposal_id']}/confirm", {})
        session = draft["plan"]["sessions"][0]
        attempt = self.attempt(session_id=session["session_id"], attempt_date=session["date"],
                               estimated_minutes=session["estimated_minutes"])
        self.assertEqual(self.post("/v1/attempts", {**attempt, "estimated_minutes": 1}).status_code, 422)
        self.assertEqual(self.post("/v1/attempts", attempt).status_code, 200)

    def test_changed_attempt_history_requires_fresh_proposal(self):
        draft = self.post("/v1/proposals", self.request()).json()
        self.post("/v1/attempts", self.attempt(outcome="failed"))
        self.assertEqual(self.post(f"/v1/proposals/{draft['proposal_id']}/confirm", {}).status_code, 409)
        fresh = self.post("/v1/proposals", self.request())
        self.assertEqual(fresh.status_code, 200, fresh.text)
        self.assertNotEqual(fresh.json()["proposal_id"], draft["proposal_id"])
        self.assertEqual(self.post(f"/v1/proposals/{fresh.json()['proposal_id']}/confirm", {}).status_code, 200)

    def test_locked_budget_conflict_refuses_confirmation_and_delete_is_scoped(self):
        draft = self.post("/v1/proposals", self.request()).json()
        self.post(f"/v1/proposals/{draft['proposal_id']}/confirm", {})
        conflict = self.post("/v1/proposals", self.request(daily_budgets=[]))
        self.assertEqual(conflict.status_code, 200, conflict.text)
        self.assertTrue(conflict.json()["plan"]["locked_budget_conflicts"])
        self.assertEqual(self.post(f"/v1/proposals/{conflict.json()['proposal_id']}/confirm", {}).status_code, 409)
        self.post("/v1/attempts", self.attempt())
        export = self.client.get("/v1/student-data", headers=self.headers)
        self.assertEqual(len(export.json()["attempts"]), 1)
        self.assertTrue(any(p["confirmed"] for p in export.json()["proposals"]))
        self.assertEqual(self.client.delete("/v1/student-data", headers=self.headers).status_code, 200)
        self.assertEqual(self.client.get("/v1/progress", headers=self.headers).json()["attempts"], [])


if __name__ == "__main__":
    unittest.main()
