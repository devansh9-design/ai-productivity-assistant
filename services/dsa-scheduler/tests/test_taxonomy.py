from copy import deepcopy
from datetime import datetime, timedelta
from importlib.util import find_spec
import json
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from uuid import uuid4
from zoneinfo import ZoneInfo

from dsa_scheduler.catalogue import prepare_request
from dsa_scheduler import taxonomy

ROOT = Path(__file__).parents[1]


def load(name):
    return json.loads((ROOT / "data" / name).read_text(encoding="utf-8"))


CATALOGUE, CURATION, TAXONOMY = load("leetcode-catalogue.json"), load("curation.json"), load("taxonomy.json")


def with_proposed():
    """A copy of the shipped curation with one mapping awaiting review.

    The shipped data may have none waiting, so the review rules are tested on a
    copy. leetcode:1979 is the only problem for its concept and nothing depends on it.
    """
    curation = deepcopy(CURATION)
    curation["problems"]["leetcode:1979"]["confidence"] = "proposed"
    return curation


class TaxonomyTests(unittest.TestCase):
    def test_shipped_data_is_consistent(self):
        taxonomy.validate(CURATION, TAXONOMY, CATALOGUE)
        self.assertEqual(CURATION["taxonomy_version"], TAXONOMY["version"])

    def test_reviewed_estimates_respect_the_difficulty_floor(self):
        floor = {"easy": 25, "medium": 40, "hard": 70}
        difficulty = {p["id"]: p["difficulty"] for p in CATALOGUE["problems"]}
        for identity, mapping in CURATION["problems"].items():
            if mapping["confidence"] == "reviewed":
                self.assertGreaterEqual(mapping["estimated_minutes"], floor[difficulty[identity]], identity)

    def test_every_mapping_records_confidence_source_and_catalogue_title(self):
        titles = {p["id"]: p["title"] for p in CATALOGUE["problems"]}
        for identity, mapping in CURATION["problems"].items():
            self.assertIn(mapping["confidence"], ("reviewed", "proposed"), identity)
            self.assertTrue(mapping["source"], identity)
            self.assertEqual(mapping["title"], titles[identity])

    def test_only_reviewed_mappings_are_planned(self):
        curation = with_proposed()
        proposed = {i for i, m in curation["problems"].items() if m["confidence"] == "proposed"}
        self.assertEqual(proposed, {"leetcode:1979"})
        request = {"include_paid": True, "completed_problem_ids": []}
        planned = {p["id"] for p in prepare_request(request, CATALOGUE, curation)["problems"]}
        self.assertFalse(planned & proposed)
        self.assertEqual(planned, {i for i, m in curation["problems"].items() if m["confidence"] == "reviewed"})

    def test_targetable_concepts_have_reviewed_problems_and_a_family(self):
        curation = with_proposed()
        listed = taxonomy.concept_list(curation, TAXONOMY)
        self.assertEqual(sorted(c["id"] for c in listed), taxonomy.reviewed_concepts(curation))
        self.assertTrue(all(c["family"] and c["family_label"] for c in listed))
        proposed_only = {c for m in curation["problems"].values() if m["confidence"] == "proposed" for c in m["concepts"]}
        proposed_only -= set(taxonomy.reviewed_concepts(curation))
        self.assertEqual(proposed_only, {"euclidean_gcd"})
        self.assertFalse(proposed_only & {c["id"] for c in listed})

    def test_coverage_reports_review_status_and_gaps(self):
        curation = with_proposed()
        report = taxonomy.coverage(curation, TAXONOMY)
        self.assertEqual(report["reviewed_problems"] + report["proposed_problems"], len(curation["problems"]))
        statuses = {c["status"] for f in report["families"] for c in f["concepts"]}
        self.assertEqual(statuses, {"reviewed", "awaiting_review"})
        self.assertTrue(report["gaps"])
        for family in report["families"]:
            self.assertEqual(family["reviewed_concepts"], sum(c["status"] == "reviewed" for c in family["concepts"]))

    def test_validation_rejects_inconsistent_data(self):
        cases = []
        bad = deepcopy(CURATION)
        bad["problems"]["leetcode:1"]["concepts"] = ["not_in_taxonomy"]
        cases.append((bad, TAXONOMY, "not in the taxonomy"))
        bad = deepcopy(CURATION)
        bad["problems"]["leetcode:1"]["title"] = "Three Sum"
        cases.append((bad, TAXONOMY, "title"))
        bad = deepcopy(CURATION)
        bad["problems"]["leetcode:1"]["confidence"] = "guessed"
        cases.append((bad, TAXONOMY, "confidence"))
        bad = with_proposed()
        bad["problems"]["leetcode:1"]["prerequisite_ids"] = ["leetcode:1979"]  # proposed
        cases.append((bad, TAXONOMY, "unreviewed"))
        bad = deepcopy(CURATION)
        bad["problems"]["leetcode:704"]["prerequisite_ids"] = ["leetcode:33"]  # 33 already needs 704
        cases.append((bad, TAXONOMY, "cycle"))
        bad_tax = deepcopy(TAXONOMY)
        bad_tax["families"][1]["concepts"].append(bad_tax["families"][0]["concepts"][0])
        cases.append((CURATION, bad_tax, "more than one family"))
        bad_tax = deepcopy(TAXONOMY)
        bad_tax["families"][0]["concepts"].append("never_mapped")
        cases.append((CURATION, bad_tax, "without any mapping"))
        bad = deepcopy(CURATION)
        bad["taxonomy_version"] = "dsa-taxonomy-v0"
        cases.append((bad, TAXONOMY, "different taxonomy"))
        for curation, tax, message in cases:
            with self.subTest(message=message), self.assertRaisesRegex(ValueError, message):
                taxonomy.validate(curation, tax, CATALOGUE)


@unittest.skipIf(find_spec("fastapi") is None or find_spec("httpx") is None, "Install the api and test extras")
class TaxonomyAPITests(unittest.TestCase):
    KEY = "local-taxonomy-api-test-key-32-chars"

    def setUp(self):
        from fastapi.testclient import TestClient
        from dsa_scheduler.api import create_app
        from support import store
        self.temp = TemporaryDirectory()
        self.client = TestClient(create_app(data_dir=ROOT / "data", api_key=self.KEY, **store(Path(self.temp.name) / "h.sqlite")))
        self.headers = {"Authorization": f"Bearer {self.KEY}", "X-Student-ID": str(uuid4())}

    def tearDown(self):
        self.temp.cleanup()

    def test_concepts_and_coverage_routes(self):
        concepts = self.client.get("/v1/concepts", headers=self.headers).json()
        self.assertEqual(sorted(c["id"] for c in concepts), taxonomy.reviewed_concepts(CURATION))
        coverage = self.client.get("/v1/coverage", headers=self.headers).json()
        self.assertEqual(coverage["taxonomy_version"], TAXONOMY["version"])
        self.assertEqual(len(coverage["families"]), len(TAXONOMY["families"]))

    def test_a_concept_without_reviewed_problems_cannot_be_targeted(self):
        from fastapi.testclient import TestClient
        from dsa_scheduler.api import create_app
        from support import store
        data = Path(self.temp.name) / "data"
        shutil.copytree(ROOT / "data", data, ignore=shutil.ignore_patterns("raw", "runtime", "source-snapshots"))
        (data / "curation.json").write_text(json.dumps(with_proposed()), encoding="utf-8")
        client = TestClient(create_app(data_dir=data, api_key=self.KEY, **store(Path(self.temp.name) / "p.sqlite")))
        today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
        body = {"goal_id": str(uuid4()), "sheet_id": "custom-leetcode-starter", "timezone": "Asia/Kolkata",
                "start_date": today.isoformat(), "deadline": (today + timedelta(days=2)).isoformat(),
                "target_concepts": ["euclidean_gcd"],
                "daily_budgets": [{"date": (today + timedelta(days=i)).isoformat(), "minutes": 60} for i in range(3)]}
        response = client.post("/v1/proposals", json=body, headers=self.headers)
        self.assertEqual(response.status_code, 422)
        self.assertIn("no reviewed problems", response.json()["detail"])


if __name__ == "__main__":
    unittest.main()
