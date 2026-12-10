import copy
import csv
import hashlib
import io
import json
from pathlib import Path
import unittest

from dsa_scheduler.catalogue import import_csv, prepare_request, SOURCE_SHA256
from dsa_scheduler import generate_plan

ROOT = Path(__file__).parents[1]


def source_csv(**updates):
    row = {"frontendQuestionId": "1", "title": "Two Sum", "titleSlug": "two-sum",
           "difficulty": "Easy", "paidOnly": "False", "topicTags": "['Array', 'Hash Table']"}
    row.update(updates)
    stream = io.StringIO()
    writer = csv.DictWriter(stream, fieldnames=row.keys())
    writer.writeheader()
    writer.writerow(row)
    return stream.getvalue().encode()


class CatalogueTests(unittest.TestCase):
    def test_normalization_retains_metadata_but_does_not_invent_concepts(self):
        raw = source_csv()
        result = import_csv(raw, "2026-10-25")
        problem = result["problems"][0]
        self.assertEqual(problem["id"], "leetcode:1")
        self.assertEqual(problem["url"], "https://leetcode.com/problems/two-sum/")
        self.assertEqual(problem["concepts"], [])
        self.assertEqual(problem["classification"], "unreviewed")
        self.assertFalse(problem["paid_only"])
        self.assertEqual(result["provenance"]["source_sha256"], hashlib.sha256(raw).hexdigest())

    def test_rejects_malformed_fields_and_executable_tag_text(self):
        for updates in ({"paidOnly": "unknown"}, {"difficulty": "Impossible"},
                        {"titleSlug": "../elsewhere"}, {"frontendQuestionId": "-1"},
                        {"topicTags": "__import__('os').system('echo unsafe')"},
                        {"topicTags": "[123]"}):
            with self.subTest(updates=updates), self.assertRaises(ValueError):
                import_csv(source_csv(**updates), "2026-10-25")

    def test_rejects_empty_missing_columns_and_duplicate_records(self):
        raw = source_csv().decode()
        for text in ("", "other\nvalue\n", raw + raw.splitlines()[-1] + "\n"):
            with self.subTest(text=text), self.assertRaises(ValueError):
                import_csv(text.encode(), "2026-10-25")

    def test_premium_requires_explicit_opt_in(self):
        catalogue = import_csv(source_csv(paidOnly="True"), "2026-10-25")
        curation = {"schema_version": "1", "version": "test", "problems": {
            "leetcode:1": {"concepts": ["hash_lookup"], "estimated_minutes": 25}}}
        with self.assertRaisesRegex(ValueError, "no reviewed"):
            prepare_request({}, catalogue, curation)
        self.assertEqual(len(prepare_request({"include_paid": True}, catalogue, curation)["problems"]), 1)
        with self.assertRaisesRegex(ValueError, "boolean"):
            prepare_request({"include_paid": "false"}, catalogue, curation)

    def test_unknown_curation_id_is_rejected(self):
        catalogue = import_csv(source_csv(), "2026-10-25")
        with self.assertRaisesRegex(ValueError, "known canonical"):
            prepare_request({}, catalogue, {"schema_version": "1", "version": "test", "problems": {"leetcode:999": {}}})

    def test_real_snapshot_and_example_plan(self):
        catalogue = json.loads((ROOT / "data/leetcode-catalogue.json").read_text(encoding="utf-8"))
        curation = json.loads((ROOT / "data/curation.json").read_text())
        request = json.loads((ROOT / "examples/leetcode-request.json").read_text())
        self.assertEqual(catalogue["provenance"]["source_sha256"], SOURCE_SHA256)
        self.assertEqual(len(catalogue["problems"]), 3511)
        self.assertEqual(len({p["id"] for p in catalogue["problems"]}), 3511)
        self.assertEqual(sum(p["paid_only"] for p in catalogue["problems"]), 711)
        before = copy.deepcopy(request)
        plan = generate_plan(prepare_request(request, catalogue, curation))
        self.assertTrue(plan["feasible"])
        self.assertEqual(request, before)
        assigned = {a["problem_id"] for d in plan["days"] for a in d["assignments"]}
        self.assertEqual(assigned, {"leetcode:1", "leetcode:3", "leetcode:704"})
        self.assertIn(curation["version"], plan["dataset_version"])


if __name__ == "__main__":
    unittest.main()
