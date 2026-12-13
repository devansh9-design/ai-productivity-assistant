"""Ordered source memberships, separate from canonical problem identities.

Imports public metadata only. No fuzzy title matching, solutions or user progress.
"""

import argparse
from collections import Counter
import gzip
import hashlib
import json
from pathlib import Path
import re
from urllib.parse import parse_qs, urlencode, urlsplit, urlunsplit


def identify(url, leetcode_by_slug, slug_aliases=None):
    """Return a canonical platform ID where known, otherwise a URL identity."""
    parts = urlsplit(url.strip())
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username or parts.password:
        raise ValueError("invalid problem URL")
    host = parts.hostname.lower().removeprefix("www.")
    path = re.sub(r"/+", "/", parts.path).rstrip("/")
    if host == "leetcode.com":
        match = re.fullmatch(r"/problems/([^/]+)(?:/.*)?", path)
        if match:
            slug = match[1]
            alias = (slug_aliases or {}).get(slug)
            if alias and alias["slug"] in leetcode_by_slug:
                renamed = leetcode_by_slug[alias["slug"]]
                return renamed["id"], f"https://leetcode.com/problems/{alias['slug']}/", "reviewed_alias"
            known = leetcode_by_slug.get(slug)
            return (known["id"] if known else f"leetcode-slug:{slug}",
                    f"https://leetcode.com/problems/{slug}/", "platform_id" if known else "slug_only")
    if host == "codeforces.com":
        match = re.fullmatch(r"/(?:problemset/problem/(\d+)/(\w+)|contest/(\d+)/problem/(\w+))", path)
        if match:
            contest, index = (match[1], match[2]) if match[1] else (match[3], match[4])
            return f"codeforces:{contest}:{index}", f"https://codeforces.com/problemset/problem/{contest}/{index}", "platform_id"
    patterns = {"cses.fi": (r"/problemset/task/(\d+)", "cses"),
                "spoj.com": (r"/problems/([^/]+)", "spoj"),
                "atcoder.jp": (r"/contests/[^/]+/tasks/([^/]+)", "atcoder"),
                "judge.yosupo.jp": (r"/problem/([^/]+)", "yosupo"),
                "geeksforgeeks.org": (r"/problems/([^/]+)(?:/\d+)?", "geeksforgeeks"),
                "practice.geeksforgeeks.org": (r"/problems/([^/]+)(?:/\d+)?", "geeksforgeeks")}
    if host in patterns:
        pattern, platform = patterns[host]
        match = re.fullmatch(pattern, path)
        if match:
            return f"{platform}:{match[1]}", urlunsplit(("https", host, path, "", "")), "platform_id"
    if host == "usaco.org" and parse_qs(parts.query).get("cpid"):
        cpid = parse_qs(parts.query)["cpid"][0]
        if cpid.isdigit():
            return f"usaco:{cpid}", f"https://usaco.org/index.php?page=viewproblem2&cpid={cpid}", "platform_id"
    query = urlencode(sorted((k, v) for k, v in parse_qs(parts.query).items() if not k.startswith("utm_")), doseq=True)
    normalized = urlunsplit(("https", host, path, query, ""))
    return f"url:{hashlib.sha256(normalized.encode()).hexdigest()}", normalized, "url_only"


def access_for(url, known, access_rules, source_paid=None):
    """Return (paid_only, basis). The catalogue wins, then the source's own flag, then a reviewed free host."""
    if known:
        return known["paid_only"], "catalogue"
    if source_paid is not None:
        return source_paid, "source_flag"
    host = (urlsplit(url).hostname or "").lower().removeprefix("www.") if url else ""
    if access_rules and host in access_rules["free_hosts"]:
        return False, "platform_rule"
    return None, "unverified"


class SheetBuilder:
    def __init__(self, sheet_id, source, catalogue, access_rules=None, reviews=None):
        self.sheet_id, self.source, self.access_rules, self.reviews = sheet_id, source, access_rules, reviews
        self.by_slug = {p["slug"]: p for p in catalogue["problems"]}
        self.known = {p["id"]: p for p in catalogue["problems"]}
        self.entries, self.problems = [], {}

    def add(self, title, group, source_key, url=None, kind="practice", fallback_id=None, source_paid=None):
        if not isinstance(title, str) or not title.strip():
            raise ValueError("sheet item is missing a title")
        if f"{self.sheet_id}:{len(self.entries) + 1}" in (self.reviews or {}).get("learning_entries", {}):
            kind = "learning"
        identity, normalized, resolution = None, None, "not_a_problem"
        if kind == "practice":
            if url:
                identity, normalized, resolution = identify(url, self.by_slug, (self.reviews or {}).get("leetcode_slugs"))
            elif fallback_id:
                identity, normalized, resolution = fallback_id, self.source["source_url"], "source_item"
            else:
                resolution = "missing_url"
            if identity and identity not in self.problems:
                known = self.known.get(identity)
                paid_only, access_basis = access_for(normalized, known, self.access_rules, source_paid)
                self.problems[identity] = {"id": identity, "title": known["title"] if known else title.strip(),
                                          "url": normalized, "paid_only": paid_only, "access_basis": access_basis,
                                          "identity_resolution": resolution, "concepts": []}
        self.entries.append({"entry_id": f"{self.sheet_id}:{len(self.entries) + 1}",
                             "position": len(self.entries) + 1, "source_key": str(source_key),
                             "title": title.strip(), "group_path": group, "kind": kind,
                             "source_url": url, "problem_id": identity, "identity_resolution": resolution})

    def result(self):
        ids = [e["problem_id"] for e in self.entries if e["problem_id"]]
        return {"schema_version": "1", "sheet_id": self.sheet_id,
                "version": self.source["version"], "provenance": self.source,
                "statistics": {"entry_count": len(self.entries), "unique_problem_count": len(set(ids)),
                               "repeated_problem_entries": len(ids) - len(set(ids)),
                               "kinds": dict(Counter(e["kind"] for e in self.entries)),
                               "identity_resolution": dict(Counter(e["identity_resolution"] for e in self.entries)),
                               "access": dict(Counter(p["access_basis"] for p in self.problems.values()))},
                "access_rules": self.access_rules["version"] if self.access_rules else None,
                "source_reviews": self.reviews["version"] if self.reviews else None,
                "not_found": sorted(i for i in (self.reviews or {}).get("not_found", {}) if i in self.problems),
                "entries": self.entries, "problems": list(self.problems.values())}


def import_babbar(raw, source, catalogue, access_rules=None, reviews=None):
    builder = SheetBuilder("love-babbar-450", source, catalogue, access_rules, reviews)
    rows = json.loads(raw.decode("utf-8-sig"))["Sheet1"]
    for index, row in enumerate(rows, 1):
        url = row["URL"].strip()
        builder.add(row["Problem: "], [row["Topic:"]], index,
                    url if url != "<->" else None, "learning" if url == "<->" else "practice")
    return builder.result()


def import_cp(files, source, catalogue, access_rules=None, reviews=None):
    builder = SheetBuilder("competitive-programming-roadmap", source, catalogue, access_rules, reviews)
    for filename, raw in sorted(files.items()):
        tier, section = None, None
        for line_number, line in enumerate(raw.decode("utf-8-sig").splitlines(), 1):
            if line.startswith("# "):
                tier = line[2:].strip()
            elif line.startswith("## "):
                section = line[3:].strip()
            elif re.match(r"^\|\s*\d+\s*\|", line):
                match = re.search(r"\[([^\]]+)\]\((https?://[^)]+)\)", line)
                if not match or not tier or not section:
                    raise ValueError(f"unrecognized CP problem row: {filename}:{line_number}")
                builder.add(match[1], [tier, section], f"{filename}:{line_number}", match[2])
    return builder.result()


def import_striver(raw, source, catalogue, access_rules=None, reviews=None):
    # Read JSON transport data as data; never execute the page's JavaScript.
    syllabi = []

    def walk(value):
        if isinstance(value, dict):
            if "sheet_syllabus" in value:
                syllabi.append(value["sheet_syllabus"])
            for child in value.values():
                walk(child)
        elif isinstance(value, list):
            for child in value:
                walk(child)

    decoder = json.JSONDecoder()
    for match in re.finditer(r"\.push\((\[1,.*?\])\)</script>", raw.decode("utf-8-sig"), re.S):
        frame = json.loads(match[1])
        if len(frame) > 1 and isinstance(frame[1], str):
            # Rows are not always newline-separated (text rows carry a length
            # instead), so decode the syllabus object where its key appears.
            for key in re.finditer(r'"sheet_syllabus"\s*:\s*', frame[1]):
                try:
                    walk({"sheet_syllabus": decoder.raw_decode(frame[1], key.end())[0]})
                except ValueError:
                    continue
    syllabi = [s for i, s in enumerate(syllabi) if s not in syllabi[:i]]
    if len(syllabi) != 1:
        raise ValueError("expected exactly one public Striver syllabus payload")
    syllabus = syllabi[0]

    def resolve(value, depth=0):
        if depth > 30:
            raise ValueError("cyclic source reference")
        if isinstance(value, str) and ":sheet_syllabus:" in value and value.startswith("$"):
            target = syllabus
            for key in value.split(":sheet_syllabus:", 1)[1].split(":"):
                target = target[int(key)] if isinstance(target, list) else target[key]
            return resolve(target, depth + 1)
        return value

    builder = SheetBuilder("striver-a2z", source, catalogue, access_rules, reviews)
    visited = set()

    def descend(index, groups):
        if index in visited:
            raise ValueError("repeated or cyclic Striver row reference")
        visited.add(index)
        row = syllabus["rows"][index]
        fields = syllabus["fields"][row[0]]
        if len(row) != len(fields) + 1:
            raise ValueError("Striver row schema mismatch")
        item = {k: resolve(v) for k, v in zip(fields, row[1:])}
        if item["type"] == "category":
            for child in item["children"]:
                descend(child, groups + [item["label"]])
        else:
            kind = item.get("layoutType", item["type"])
            if kind not in ("learning", "practice", "contest"):
                raise ValueError(f"unknown Striver item type: {kind}")
            url = item.get("leetcode_link")
            if url and not url.startswith("http"):
                raise ValueError("unresolved Striver LeetCode reference")
            # The page flags TUF+ items itself. A trial item, or one without the flag,
            # stays unverified rather than being assumed free.
            premium = item.get("isPremium")
            source_paid = True if premium is True else False if premium is False and not item.get("is_trial") else None
            builder.add(item["label"], groups, item["id"], url, kind,
                        fallback_id=f"takeuforward:{item['id']}", source_paid=source_paid)

    for root in syllabus["roots"]:
        descend(root, [])
    if len(visited) != len(syllabus["rows"]):
        raise ValueError("Striver contains unreachable syllabus rows")
    return builder.result()


def skipped_not_found(request, sheet):
    """Problems in the selected scope whose links are recorded as no longer existing."""
    selected = request.get("selected_entry_ids")
    entries = [e for e in sheet["entries"] if selected is None or e["entry_id"] in selected]
    dead = set(sheet.get("not_found", []))
    return list(dict.fromkeys(e["problem_id"] for e in entries if e["kind"] == "practice" and e["problem_id"] in dead))


def prepare_sheet_request(request, sheet):
    """Require explicit estimates/access decisions; never silently drop sheet rows.

    The one exception is a link recorded as not found (source-reviews.json): it cannot
    be studied, so it is left out and reported in the plan's scope instead.
    """
    if request.get("sheet_id") != sheet["sheet_id"]:
        raise ValueError("request sheet_id does not match selected sheet")
    estimates = request.get("estimates", {})
    completed = set(request.get("completed_problem_ids", []))
    entries = sheet["entries"]
    selected = request.get("selected_entry_ids")
    if selected is not None:
        if not isinstance(selected, list) or not selected or any(not isinstance(v, str) for v in selected):
            raise ValueError("selected_entry_ids must be a nonempty list of membership IDs")
        if len(set(selected)) != len(selected) or set(selected) - {e["entry_id"] for e in entries}:
            raise ValueError("selected_entry_ids contains duplicate or unknown memberships")
        entries = [e for e in entries if e["entry_id"] in selected]
    ordered = list(dict.fromkeys(e["problem_id"] for e in entries if e["kind"] == "practice"))
    if None in ordered:
        raise ValueError("sheet has practice entries without a problem identity")
    dead = set(sheet.get("not_found", []))
    ordered = [i for i in ordered if i not in dead]
    if not ordered:
        raise ValueError("every selected problem's link is recorded as no longer existing; choose other entries")
    catalogue = {p["id"]: p for p in sheet["problems"]}
    problems = []
    for identity in ordered:
        problem = catalogue[identity]
        if identity not in completed:
            if problem["paid_only"] is True and request.get("include_paid") is not True:
                raise ValueError(f"sheet includes premium problem {identity}; explicitly approve access or choose a subset")
            if problem["paid_only"] is None and request.get("include_unknown_access") is not True:
                raise ValueError(f"access status is unknown for {identity}; explicitly approve before planning")
        if identity not in estimates:
            raise ValueError(f"provide estimated study minutes for {identity}")
        problems.append({"id": identity, "title": problem["title"], "url": problem["url"],
                         "estimated_minutes": estimates[identity], "concepts": []})
    return {**request, "schema_version": "1", "mode": "sheet", "sheet_problem_ids": ordered,
            "problems": problems, "dataset_version": sheet["version"]}


def generate_sheet_plan(request, sheet):
    from .engine import generate_plan

    result = generate_plan(prepare_sheet_request(request, sheet))
    result["source_sheet_scope"] = {
        "scope": "explicit_subset" if request.get("selected_entry_ids") is not None else "unique_practice_problems",
        "total_source_entries": len(sheet["entries"]),
        "selected_source_entries": len(request.get("selected_entry_ids", sheet["entries"])),
        "learning_and_contests_scheduled": False,
        "repeated_problem_policy": "Keep all source memberships; schedule each canonical problem once.",
        "skipped_not_found": skipped_not_found(request, sheet),
    }
    return result


def main():
    parser = argparse.ArgumentParser(description="Import pinned ordered sheet metadata")
    parser.add_argument("--raw", type=Path, default=Path("data/raw/sheets"))
    parser.add_argument("--manifest", type=Path, default=Path("data/sheet-sources.json"))
    parser.add_argument("--catalogue", type=Path, default=Path("data/leetcode-catalogue.json"))
    parser.add_argument("--access-rules", type=Path, default=Path("data/access-rules.json"))
    parser.add_argument("--reviews", type=Path, default=Path("data/source-reviews.json"))
    parser.add_argument("--output", type=Path, default=Path("data/sheets"))
    args = parser.parse_args()
    sources = json.loads(args.manifest.read_text(encoding="utf-8"))
    catalogue = json.loads(args.catalogue.read_text(encoding="utf-8"))
    access_rules = json.loads(args.access_rules.read_text(encoding="utf-8"))
    reviews = json.loads(args.reviews.read_text(encoding="utf-8"))
    outputs = []
    for kind, source in sources.items():
        files = {}
        for entry in source["files"]:
            raw_path = args.raw / entry["path"]
            if raw_path.exists():
                raw = raw_path.read_bytes()
            elif source.get("snapshot_file"):
                raw = gzip.decompress((args.manifest.parent / source["snapshot_file"]).read_bytes())
            else:
                raise ValueError(f"source is missing: {entry['path']}; run scripts/fetch-sheets.ps1")
            if hashlib.sha256(raw).hexdigest() != entry["sha256"]:
                raise ValueError(f"source checksum mismatch: {entry['path']}")
            files[entry["path"]] = raw
        importer = {"striver": import_striver, "babbar": import_babbar, "cp": import_cp}[kind]
        result = importer(files if kind == "cp" else next(iter(files.values())), source, catalogue, access_rules, reviews)
        outputs.append(result)
    args.output.mkdir(parents=True, exist_ok=True)
    for result in outputs:
        (args.output / f"{result['sheet_id']}.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(result["sheet_id"], json.dumps(result["statistics"]))


if __name__ == "__main__":
    main()
