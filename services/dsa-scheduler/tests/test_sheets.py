import copy
import gzip
import hashlib
import json
from pathlib import Path
import unittest

from dsa_scheduler.sheets import identify, import_babbar, import_cp, import_striver, SheetBuilder, generate_sheet_plan

ROOT = Path(__file__).parents[1]
SOURCE = {"source_url": "https://example.org/sheet", "version": "fixture-v1"}
CATALOGUE = {"problems": [{"id": "leetcode:1", "slug": "two-sum", "title": "Two Sum", "paid_only": False}]}


def reviewed_inputs():
    return (json.loads((ROOT / "data/access-rules.json").read_text(encoding="utf-8")),
            json.loads((ROOT / "data/source-reviews.json").read_text(encoding="utf-8")))


class SheetTests(unittest.TestCase):
    def test_canonical_platform_identities(self):
        known = {p["slug"]: p for p in CATALOGUE["problems"]}
        cases = {"https://leetcode.com/problems/two-sum/description/": "leetcode:1",
                 "https://codeforces.com/contest/4/problem/A": "codeforces:4:A",
                 "https://codeforces.com/problemset/problem/4/A": "codeforces:4:A",
                 "https://cses.fi/problemset/task/1068/": "cses:1068",
                 "https://www.spoj.com/problems/FCTRL/": "spoj:FCTRL",
                 "https://atcoder.jp/contests/abc100/tasks/abc100_a": "atcoder:abc100_a",
                 "https://usaco.org/index.php?page=viewproblem2&cpid=509": "usaco:509",
                 "https://leetcode.com/problems/new-unknown-problem/": "leetcode-slug:new-unknown-problem"}
        for url, expected in cases.items():
            with self.subTest(url=url):
                self.assertEqual(identify(url, known)[0], expected)
        self.assertEqual(identify("https://practice.geeksforgeeks.org/problems/test/0", known)[0],
                         identify("https://www.geeksforgeeks.org/problems/test/1", known)[0])

    def test_rejects_unsafe_urls_and_keeps_unknown_urls_distinct(self):
        for url in ("javascript:alert(1)", "https://user:password@example.org/problem", "/local/path"):
            with self.assertRaises(ValueError):
                identify(url, {})
        self.assertNotEqual(identify("https://example.org/a", {})[0], identify("https://example.org/b", {})[0])

    def test_babbar_keeps_order_and_theory_rows(self):
        raw = json.dumps({"Sheet1": [
            {"Topic:": "Array", "Problem: ": "A", "URL": "https://leetcode.com/problems/two-sum/"},
            {"Topic:": "String", "Problem: ": "Theory", "URL": "<->"}]}).encode()
        sheet = import_babbar(raw, SOURCE, CATALOGUE)
        self.assertEqual([e["title"] for e in sheet["entries"]], ["A", "Theory"])
        self.assertEqual(sheet["entries"][1]["kind"], "learning")
        self.assertIsNone(sheet["entries"][1]["problem_id"])

    def test_access_comes_from_catalogue_then_reviewed_free_hosts(self):
        rules = {"version": "rules-test", "free_hosts": {"geeksforgeeks.org": "free", "practice.geeksforgeeks.org": "free"}}
        raw = json.dumps({"Sheet1": [
            {"Topic:": "A", "Problem: ": "Known", "URL": "https://leetcode.com/problems/two-sum/"},
            {"Topic:": "A", "Problem: ": "Practice", "URL": "https://practice.geeksforgeeks.org/problems/x/1"},
            {"Topic:": "A", "Problem: ": "Article", "URL": "https://www.geeksforgeeks.org/some-article/"},
            {"Topic:": "A", "Problem: ": "Unlisted", "URL": "https://example.org/problem"},
            {"Topic:": "A", "Problem: ": "New LC", "URL": "https://leetcode.com/problems/brand-new/"}]}).encode()
        sheet = import_babbar(raw, SOURCE, CATALOGUE, rules)
        access = [(p["paid_only"], p["access_basis"]) for p in sheet["problems"]]
        self.assertEqual(access, [(False, "catalogue"), (False, "platform_rule"), (False, "platform_rule"),
                                  (None, "unverified"), (None, "unverified")])
        self.assertEqual(sheet["access_rules"], "rules-test")
        self.assertEqual(sheet["statistics"]["access"], {"catalogue": 1, "platform_rule": 2, "unverified": 2})
        # Without rules, everything outside the catalogue stays unverified.
        self.assertEqual(import_babbar(raw, SOURCE, CATALOGUE)["statistics"]["access"],
                         {"catalogue": 1, "unverified": 4})

    def test_reviewed_slug_renames_and_learning_rows(self):
        catalogue = {"problems": CATALOGUE["problems"] + [
            {"id": "leetcode:28", "slug": "find-the-index-of-the-first-occurrence-in-a-string",
             "title": "Find the Index of the First Occurrence in a String", "paid_only": False}]}
        reviews = {"version": "reviews-test",
                   "leetcode_slugs": {"implement-strstr": {"slug": "find-the-index-of-the-first-occurrence-in-a-string"}},
                   "not_found": {"leetcode-slug:gone": "checked"},
                   "learning_entries": {"love-babbar-450:2": "code link, not an exercise"}}
        raw = json.dumps({"Sheet1": [
            {"Topic:": "S", "Problem: ": "strStr", "URL": "https://leetcode.com/problems/implement-strstr/"},
            {"Topic:": "G", "Problem: ": "Code", "URL": "https://1drv.ms/t/s!abc"},
            {"Topic:": "G", "Problem: ": "Gone", "URL": "https://leetcode.com/problems/gone/"}]}).encode()
        sheet = import_babbar(raw, SOURCE, catalogue, None, reviews)
        first, code, gone = sheet["entries"]
        self.assertEqual((first["problem_id"], first["identity_resolution"]), ("leetcode:28", "reviewed_alias"))
        self.assertEqual(first["source_url"], "https://leetcode.com/problems/implement-strstr/")
        self.assertEqual(sheet["problems"][0]["url"], "https://leetcode.com/problems/find-the-index-of-the-first-occurrence-in-a-string/")
        self.assertEqual((code["kind"], code["problem_id"]), ("learning", None))
        self.assertEqual(code["source_url"], "https://1drv.ms/t/s!abc")
        self.assertEqual(gone["problem_id"], "leetcode-slug:gone")
        self.assertEqual(sheet["not_found"], ["leetcode-slug:gone"])
        self.assertEqual(sheet["source_reviews"], "reviews-test")
        # An alias whose target is not in the catalogue is ignored rather than invented.
        self.assertEqual(identify("https://leetcode.com/problems/implement-strstr/", {},
                                  reviews["leetcode_slugs"])[0], "leetcode-slug:implement-strstr")

    def test_committed_babbar_snapshot_needs_no_unverified_access(self):
        sheet = json.loads((ROOT / "data/sheets/love-babbar-450.json").read_text(encoding="utf-8"))
        self.assertTrue(all(p["access_basis"] in ("catalogue", "platform_rule") for p in sheet["problems"]))
        self.assertEqual(sheet["statistics"]["kinds"], {"practice": 444, "learning": 4})
        rules = json.loads((ROOT / "data/access-rules.json").read_text(encoding="utf-8"))
        self.assertNotIn("leetcode.com", rules["free_hosts"])

    def test_cp_preserves_tier_and_section_and_repeated_memberships(self):
        text = "# Tier 1\n## Arrays\n| 1 | [One](https://leetcode.com/problems/two-sum/) | LC |\n| 2 | [Again](https://leetcode.com/problems/two-sum/) | LC |\n"
        sheet = import_cp({"tier_01.md": text.encode()}, SOURCE, CATALOGUE)
        self.assertEqual(sheet["entries"][0]["group_path"], ["Tier 1", "Arrays"])
        self.assertEqual(sheet["statistics"]["repeated_problem_entries"], 1)
        self.assertEqual(len(sheet["problems"]), 1)
        with self.assertRaises(ValueError):
            import_cp({"tier_01.md": b"# Tier 1\n## Arrays\n| 1 | No link |"}, SOURCE, CATALOGUE)

    def test_striver_decodes_public_transport_without_executing_javascript(self):
        syllabus = {"fields": [["id", "type", "label", "children"],
                               ["id", "type", "layoutType", "label", "leetcode_link"]],
                    "rows": [[0, 1, "category", "Arrays", [1]],
                             [1, 2, "item", "practice", "Two Sum", "https://leetcode.com/problems/two-sum/"]],
                    "roots": [0]}
        frame = [1, "2c:" + json.dumps({"sheet_syllabus": syllabus})]
        raw = ("<script>self.__next_f.push(" + json.dumps(frame) + ")</script>").encode()
        sheet = import_striver(raw, SOURCE, CATALOGUE)
        self.assertEqual(sheet["entries"][0]["problem_id"], "leetcode:1")
        self.assertEqual(sheet["entries"][0]["group_path"], ["Arrays"])
        with self.assertRaises(ValueError):
            import_striver(b"<html>Changed format</html>", SOURCE, CATALOGUE)

    def test_striver_reads_each_items_premium_flag(self):
        syllabus = {"fields": [["id", "type", "label", "children"],
                               ["id", "type", "layoutType", "label", "is_trial", "isPremium"],
                               ["id", "type", "layoutType", "label"]],
                    "rows": [[0, 1, "category", "Basics", [1, 2, 3, 4]],
                             [1, 2, "item", "practice", "Free one", False, False],
                             [1, 3, "item", "practice", "TUF+ one", False, True],
                             [1, 4, "item", "practice", "Trial one", True, False],
                             [2, 5, "item", "practice", "No flag"]],
                    "roots": [0]}
        # A length-prefixed text row runs straight into the next row, with no newline.
        frame = [1, "70:T5,hello2c:" + json.dumps({"sheet_syllabus": syllabus})]
        raw = ("<script>(self.__next_f=self.__next_f||[]).push(" + json.dumps(frame) + ")</script>").encode()
        rules = json.loads((ROOT / "data/access-rules.json").read_text(encoding="utf-8"))
        sheet = import_striver(raw, SOURCE, CATALOGUE, rules)
        access = {p["title"]: (p["paid_only"], p["access_basis"]) for p in sheet["problems"]}
        self.assertEqual(access, {"Free one": (False, "source_flag"), "TUF+ one": (True, "source_flag"),
                                  "Trial one": (None, "unverified"), "No flag": (None, "unverified")})
        self.assertNotIn("takeuforward.org", rules["free_hosts"])

    def test_planning_leaves_out_links_recorded_as_not_found(self):
        def build(reviews=None):
            builder = SheetBuilder("test", SOURCE, CATALOGUE, reviews=reviews)
            builder.add("A", ["Arrays"], 1, "https://leetcode.com/problems/two-sum/")
            builder.add("Dead", ["Arrays"], 2, "https://leetcode.com/problems/no-such-problem-here/")
            return builder.result()
        dead = build()["entries"][1]["problem_id"]
        sheet = build({"version": "t", "not_found": {dead: "gone"}})
        self.assertEqual(sheet["not_found"], [dead])
        request = {"sheet_id": "test", "timezone": "Asia/Kolkata", "start_date": "2026-11-01", "deadline": "2026-11-02",
                   "daily_budgets": [{"date": "2026-11-01", "minutes": 60}, {"date": "2026-11-02", "minutes": 60}],
                   "estimates": {"leetcode:1": 25}}
        plan = generate_sheet_plan(request, sheet)
        self.assertEqual({a["problem_id"] for d in plan["days"] for a in d["assignments"]}, {"leetcode:1"})
        self.assertEqual(plan["source_sheet_scope"]["skipped_not_found"], [dead])
        with self.assertRaisesRegex(ValueError, "no longer existing"):
            generate_sheet_plan({**request, "selected_entry_ids": ["test:2"]}, sheet)

    def test_planning_requires_estimates_and_explicit_access_and_reports_scope(self):
        builder = SheetBuilder("test", SOURCE, CATALOGUE)
        builder.add("A", ["Arrays"], 1, "https://leetcode.com/problems/two-sum/")
        builder.add("Repeated", ["Arrays"], 2, "https://leetcode.com/problems/two-sum/")
        builder.add("Theory", ["Basics"], 3, kind="learning")
        sheet = builder.result()
        request = {"sheet_id": "test", "timezone": "Asia/Kolkata", "start_date": "2026-11-01", "deadline": "2026-11-01",
                   "daily_budgets": [{"date": "2026-11-01", "minutes": 60}], "estimates": {"leetcode:1": 25}}
        plan = generate_sheet_plan(request, sheet)
        self.assertTrue(plan["feasible"])
        self.assertEqual(len(plan["days"][0]["assignments"]), 1)
        self.assertFalse(plan["source_sheet_scope"]["learning_and_contests_scheduled"])
        with self.assertRaisesRegex(ValueError, "estimated"):
            generate_sheet_plan({**request, "estimates": {}}, sheet)
        premium = copy.deepcopy(sheet)
        premium["problems"][0]["paid_only"] = True
        with self.assertRaisesRegex(ValueError, "premium"):
            generate_sheet_plan(request, premium)
        self.assertTrue(generate_sheet_plan({**request, "include_paid": True}, premium)["feasible"])
        unknown = copy.deepcopy(sheet)
        unknown["problems"][0]["paid_only"] = None
        with self.assertRaisesRegex(ValueError, "unknown"):
            generate_sheet_plan(request, unknown)
        subset = generate_sheet_plan({**request, "selected_entry_ids": ["test:1"]}, sheet)
        self.assertEqual(subset["source_sheet_scope"]["scope"], "explicit_subset")

    def test_committed_snapshots_have_contiguous_order_and_shared_identities(self):
        counts = {"striver-a2z": 511, "love-babbar-450": 448, "competitive-programming-roadmap": 790}
        for name, count in counts.items():
            sheet = json.loads((ROOT / f"data/sheets/{name}.json").read_text(encoding="utf-8"))
            with self.subTest(name=name):
                self.assertEqual(len(sheet["entries"]), count)
                self.assertEqual([e["position"] for e in sheet["entries"]], list(range(1, count + 1)))
                problems = {p["id"] for p in sheet["problems"]}
                self.assertTrue(all(e["problem_id"] in problems for e in sheet["entries"] if e["kind"] == "practice"))
                self.assertTrue(all(e["group_path"] for e in sheet["entries"]))
        cp = json.loads((ROOT / "data/sheets/competitive-programming-roadmap.json").read_text(encoding="utf-8"))
        self.assertEqual(len({e["group_path"][0] for e in cp["entries"]}), 10)
        striver = json.loads((ROOT / "data/sheets/striver-a2z.json").read_text(encoding="utf-8"))
        self.assertIn("leetcode:1", {p["id"] for p in striver["problems"]} & {p["id"] for p in cp["problems"]})

    def test_archived_official_payload_reproduces_striver_snapshot(self):
        manifest = json.loads((ROOT / "data/sheet-sources.json").read_text(encoding="utf-8"))
        source = manifest["striver"]
        snapshot = ROOT / "data" / source["snapshot_file"]
        if not snapshot.exists():
            # The saved third-party page is kept out of the public repository
            # (.gitignore); this check runs only where a local copy exists.
            self.skipTest("local Striver page snapshot not present")
        raw = gzip.decompress(snapshot.read_bytes())
        self.assertEqual(hashlib.sha256(raw).hexdigest(), source["files"][0]["sha256"])
        catalogue = json.loads((ROOT / "data/leetcode-catalogue.json").read_text(encoding="utf-8"))
        imported = import_striver(raw, source, catalogue, *reviewed_inputs())
        saved = json.loads((ROOT / "data/sheets/striver-a2z.json").read_text(encoding="utf-8"))
        self.assertEqual(imported, saved)

    def test_pinned_community_sources_reproduce_babbar_and_cp_snapshots(self):
        # data/raw is ignored; scripts/fetch-sheets.ps1 downloads the pinned,
        # checksummed files. Regeneration must keep membership and order.
        manifest = json.loads((ROOT / "data/sheet-sources.json").read_text(encoding="utf-8"))
        catalogue = json.loads((ROOT / "data/leetcode-catalogue.json").read_text(encoding="utf-8"))
        raw_folder = ROOT / "data/raw/sheets"
        for kind, sheet_id in (("babbar", "love-babbar-450"), ("cp", "competitive-programming-roadmap")):
            with self.subTest(sheet=sheet_id):
                files = {}
                for entry in manifest[kind]["files"]:
                    path = raw_folder / entry["path"]
                    if not path.exists():
                        self.skipTest("pinned raw sources not downloaded; run scripts/fetch-sheets.ps1")
                    files[entry["path"]] = path.read_bytes()
                    self.assertEqual(hashlib.sha256(files[entry["path"]]).hexdigest(), entry["sha256"])
                raw = files if kind == "cp" else next(iter(files.values()))
                importer = import_cp if kind == "cp" else import_babbar
                imported = importer(raw, manifest[kind], catalogue, *reviewed_inputs())
                saved = json.loads((ROOT / f"data/sheets/{sheet_id}.json").read_text(encoding="utf-8"))
                self.assertEqual(imported, saved)

    def test_real_sheet_example_reports_explicit_single_problem_scope(self):
        sheet = json.loads((ROOT / "data/sheets/competitive-programming-roadmap.json").read_text(encoding="utf-8"))
        request = json.loads((ROOT / "examples/sheet-request.json").read_text(encoding="utf-8"))
        result = generate_sheet_plan(request, sheet)
        self.assertTrue(result["feasible"])
        self.assertEqual(result["days"][0]["assignments"][0]["problem_id"], "leetcode:1")
        self.assertEqual(result["source_sheet_scope"]["scope"], "explicit_subset")
        self.assertEqual(result["source_sheet_scope"]["selected_source_entries"], 1)


if __name__ == "__main__":
    unittest.main()
