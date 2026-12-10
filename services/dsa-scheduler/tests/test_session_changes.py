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
KEY = "local-session-change-test-key-32-chars"
TZ = "Asia/Kolkata"


class SessionChangeTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.path = Path(self.temp.name) / "history.sqlite"
        self.client = TestClient(create_app(data_dir=ROOT / "data", api_key=KEY, **store(self.path)))
        self.headers = {"Authorization": f"Bearer {KEY}", "X-Student-ID": str(uuid4())}
        self.goal = str(uuid4())
        self.today = datetime.now(ZoneInfo(TZ)).date()
        self.previews = {}

    def tearDown(self):
        self.temp.cleanup()

    def day(self, offset):
        return (self.today + timedelta(days=offset)).isoformat()

    def post(self, path, data, headers=None):
        return self.client.post(path, json=data, headers=headers or self.headers)

    def confirm_plan(self, concepts=("hash_complement_lookup",), days=4, minutes=60):
        body = {"goal_id": self.goal, "sheet_id": "custom-leetcode-starter", "level": "intermediate", "timezone": TZ,
                "start_date": self.day(0), "deadline": self.day(days - 1), "target_concepts": list(concepts),
                "daily_budgets": [{"date": self.day(i), "minutes": minutes} for i in range(days)]}
        draft = self.post("/v1/proposals", body)
        self.assertEqual(draft.status_code, 200, draft.text)
        confirmed = self.post(f"/v1/proposals/{draft.json()['proposal_id']}/confirm", {})
        self.assertEqual(confirmed.status_code, 200, confirmed.text)
        return draft.json()["plan"]["sessions"]

    def sessions(self, day):
        return self.client.get(f"/v1/sessions?day={day}", headers=self.headers).json()["sessions"]

    def change(self, session_id, action, new_date=None, goal=None, headers=None):
        body = {"goal_id": goal or self.goal, "action": action, "timezone": TZ}
        if new_date:
            body["new_date"] = new_date
        response = self.post(f"/v1/sessions/{session_id}/changes", body, headers)
        if response.status_code == 200:
            self.previews[response.json()["change_id"]] = session_id
        return response

    def confirm(self, change_id, headers=None, session_id=None):
        session_id = session_id or self.previews[change_id]
        return self.post(f"/v1/session-changes/{change_id}/confirm", {"session_id": session_id, "timezone": TZ}, headers)

    def test_preview_changes_nothing_until_confirmed_then_cancel_removes_session(self):
        session = self.confirm_plan()[0]
        preview = self.change(session["session_id"], "cancel")
        self.assertEqual(preview.status_code, 200, preview.text)
        self.assertFalse(preview.json()["confirmed"])
        self.assertIsNone(preview.json()["replacement"])
        self.assertIn(session["session_id"], [s["session_id"] for s in self.sessions(session["date"])])
        done = self.confirm(preview.json()["change_id"])
        self.assertEqual(done.status_code, 200, done.text)
        self.assertTrue(done.json()["confirmed"])
        self.assertTrue(done.json()["confirmed_at"])
        self.assertNotIn(session["session_id"], [s["session_id"] for s in self.sessions(session["date"])])
        upcoming = self.client.get(f"/v1/upcoming?goal_id={self.goal}&from_day={self.day(0)}", headers=self.headers).json()
        self.assertNotIn(session["session_id"], [s["session_id"] for s in upcoming["sessions"]])
        self.assertEqual(self.client.get(f"/v1/upcoming?goal_id={self.goal}&from_day=bad", headers=self.headers).status_code, 422)
        # Confirming again is idempotent.
        self.assertEqual(self.confirm(preview.json()["change_id"]).json(), done.json())

    def test_move_keeps_history_and_gives_a_new_session_on_the_new_date(self):
        session = self.confirm_plan()[0]
        preview = self.change(session["session_id"], "move", self.day(2))
        self.assertEqual(preview.status_code, 200, preview.text)
        replacement = preview.json()["replacement"]
        self.assertEqual(replacement["date"], self.day(2))
        self.assertEqual(replacement["moved_from_session_id"], session["session_id"])
        self.assertNotEqual(replacement["session_id"], session["session_id"])
        self.assertIsInstance(preview.json()["target_day_confirmed_minutes"], int)
        self.assertEqual(self.confirm(preview.json()["change_id"]).status_code, 200)
        self.assertNotIn(session["session_id"], [s["session_id"] for s in self.sessions(session["date"])])
        moved = [s for s in self.sessions(self.day(2)) if s["session_id"] == replacement["session_id"]]
        self.assertEqual(len(moved), 1)
        # The old session can no longer take attempts; the new one can, on its date only.
        attempt = {"attempt_id": str(uuid4()), "goal_id": self.goal, "problem_id": session["problem_id"],
                   "attempt_date": session["date"], "timezone": TZ, "outcome": "solved", "minutes": 20,
                   "estimated_minutes": session["estimated_minutes"], "used_hint": False, "used_editorial": False,
                   "session_id": session["session_id"]}
        self.assertEqual(self.post("/v1/attempts", attempt).status_code, 422)
        # The audit trail is exported.
        export = self.client.get("/v1/student-data", headers=self.headers).json()
        self.assertEqual([c["action"] for c in export["session_changes"]], ["move"])
        self.assertTrue(export["session_changes"][0]["confirmed"])

    def test_a_replan_after_a_change_keeps_the_change(self):
        session = self.confirm_plan()[0]
        self.confirm(self.change(session["session_id"], "move", self.day(3)).json()["change_id"])
        replan = self.post("/v1/proposals", {"goal_id": self.goal, "sheet_id": "custom-leetcode-starter", "level": "intermediate",
                                             "timezone": TZ, "start_date": self.day(0), "deadline": self.day(3),
                                             "target_concepts": ["hash_complement_lookup"],
                                             "daily_budgets": [{"date": self.day(i), "minutes": 60} for i in range(4)]})
        self.assertEqual(replan.status_code, 200, replan.text)
        planned = replan.json()["plan"]["sessions"]
        self.assertFalse(any(s["session_id"] == session["session_id"] for s in planned))
        self.assertTrue(any(s.get("moved_from_session_id") == session["session_id"] and s["locked"] for s in planned))

    def test_stale_previews_are_rejected(self):
        sessions = self.confirm_plan(concepts=("hash_complement_lookup", "running_minimum"))
        first, second = sessions[0], sessions[1]
        a = self.change(first["session_id"], "cancel").json()
        b = self.change(second["session_id"], "cancel").json()
        self.assertEqual(self.confirm(a["change_id"]).status_code, 200)
        stale = self.confirm(b["change_id"])
        self.assertEqual(stale.status_code, 409)
        self.assertIn("preview the change again", stale.json()["detail"])
        fresh = self.change(second["session_id"], "cancel").json()
        self.assertEqual(self.confirm(fresh["change_id"]).status_code, 200)

    def test_a_session_with_a_recorded_attempt_cannot_be_changed(self):
        session = self.confirm_plan()[0]
        self.assertEqual(session["date"], self.day(0))
        preview = self.change(session["session_id"], "cancel").json()
        attempt = {"attempt_id": str(uuid4()), "goal_id": self.goal, "problem_id": session["problem_id"],
                   "attempt_date": session["date"], "timezone": TZ, "outcome": "solved", "minutes": 20,
                   "estimated_minutes": session["estimated_minutes"], "used_hint": False, "used_editorial": False,
                   "session_id": session["session_id"]}
        self.assertEqual(self.post("/v1/attempts", attempt).status_code, 200)
        self.assertEqual(self.confirm(preview["change_id"]).status_code, 409)
        again = self.change(session["session_id"], "cancel")
        self.assertEqual(again.status_code, 422)
        self.assertIn("history is kept", again.json()["detail"])

    def test_invalid_moves_and_other_students_are_refused(self):
        session = self.confirm_plan()[0]
        cases = [self.change(session["session_id"], "move", (self.today - timedelta(days=1)).isoformat()),
                 self.change(session["session_id"], "move", session["date"]),
                 self.change(session["session_id"], "move"),
                 self.post(f"/v1/sessions/{session['session_id']}/changes",
                           {"goal_id": self.goal, "action": "cancel", "new_date": self.day(1), "timezone": TZ})]
        for response in cases:
            with self.subTest(response=response.text):
                self.assertEqual(response.status_code, 422)
        self.assertEqual(self.change(str(uuid4()), "cancel").status_code, 404)
        self.assertEqual(self.change(session["session_id"], "cancel", goal=str(uuid4())).status_code, 404)
        other = {**self.headers, "X-Student-ID": str(uuid4())}
        self.assertEqual(self.change(session["session_id"], "cancel", headers=other).status_code, 404)
        preview = self.change(session["session_id"], "cancel").json()
        self.assertEqual(self.confirm(preview["change_id"], headers=other).status_code, 404)
        # Naming a different session changes nothing.
        self.assertEqual(self.confirm(preview["change_id"], session_id=str(uuid4())).status_code, 404)
        self.assertIn(session["session_id"], [s["session_id"] for s in self.sessions(session["date"])])

    def test_moves_keep_prerequisite_order(self):
        # Search in Rotated Sorted Array (leetcode:33) needs Binary Search (leetcode:704) first.
        sessions = self.confirm_plan(concepts=("rotated_array_binary_search",), days=4, minutes=60)
        by_problem = {s["problem_id"]: s for s in sessions if s["kind"] == "practice"}
        parent, child = by_problem["leetcode:704"], by_problem["leetcode:33"]
        self.assertEqual((parent["date"], child["date"]), (self.day(0), self.day(1)))
        too_late = self.change(parent["session_id"], "move", self.day(3))
        self.assertEqual(too_late.status_code, 422, too_late.text)
        self.assertIn("depends on this problem", too_late.json()["detail"])
        same_day = self.change(parent["session_id"], "move", self.day(1))
        self.assertEqual(same_day.status_code, 200, same_day.text)
        self.assertEqual(self.confirm(same_day.json()["change_id"]).status_code, 200)
        too_early = self.change(child["session_id"], "move", self.day(0))
        self.assertEqual(too_early.status_code, 422, too_early.text)
        self.assertIn("is a prerequisite", too_early.json()["detail"])
        self.assertEqual(self.change(child["session_id"], "move", self.day(3)).status_code, 200)

if __name__ == "__main__":
    unittest.main()
