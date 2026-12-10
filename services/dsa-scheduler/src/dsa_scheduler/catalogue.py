"""Import the pinned kaysss metadata CSV; never evaluate source tag text."""

import argparse
import ast
from collections import Counter
import csv
from datetime import date
import hashlib
import io
import json
from pathlib import Path
import re
import sys

REVISION = "81f5c9e681bbcc6d334a17fc7d8666c9a039d7a8"
SOURCE = "https://huggingface.co/datasets/kaysss/leetcode-problem-set"
CSV_URL = f"{SOURCE}/resolve/{REVISION}/data.csv"
VERSION = f"kaysss-leetcode-{REVISION}"
SOURCE_SHA256 = "ad3828cb457962a0aa63553cdaf07240f671074ecc95542035be6fe91604dfef"


def import_csv(raw: bytes, retrieved_at: str) -> dict:
    """Fail the complete import on malformed/duplicate rows; no partial output."""
    if date.fromisoformat(retrieved_at).isoformat() != retrieved_at:
        raise ValueError("retrieved_at must be YYYY-MM-DD")
    reader = csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))
    required = {"frontendQuestionId", "title", "titleSlug", "difficulty", "paidOnly", "topicTags"}
    if not required <= set(reader.fieldnames or []):
        raise ValueError("CSV is missing required metadata columns")
    rows, identities, slugs = [], set(), set()
    for number, row in enumerate(reader, 2):
        try:
            identity = row["frontendQuestionId"]
            slug = row["titleSlug"]
            if not re.fullmatch(r"[1-9][0-9]*", identity or ""):
                raise ValueError("problem ID must be a positive numeric frontend ID")
            if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug or ""):
                raise ValueError("invalid title slug")
            if identity in identities or slug in slugs:
                raise ValueError("duplicate ID or slug")
            title = row["title"].strip()
            if not title or row["difficulty"] not in ("Easy", "Medium", "Hard"):
                raise ValueError("missing title or invalid difficulty")
            if row["paidOnly"] not in ("True", "False"):
                raise ValueError("paidOnly must be True or False")
            topics = ast.literal_eval(row["topicTags"])
            if not isinstance(topics, list) or any(not isinstance(t, str) or not t.strip() for t in topics):
                raise ValueError("topicTags must be a list of nonempty strings")
            rows.append({"id": f"leetcode:{identity}", "platform": "leetcode",
                         "platform_problem_id": identity, "title": title, "slug": slug,
                         "url": f"https://leetcode.com/problems/{slug}/",
                         "difficulty": row["difficulty"].lower(), "paid_only": row["paidOnly"] == "True",
                         "topics": sorted(set(topics)), "concepts": [], "classification": "unreviewed"})
            identities.add(identity)
            slugs.add(slug)
        except (ValueError, SyntaxError, TypeError, AttributeError) as error:
            raise ValueError(f"Invalid metadata at CSV row {number}: {error}") from error
    if not rows:
        raise ValueError("CSV contains no problems")
    rows.sort(key=lambda p: int(p["platform_problem_id"]))
    return {"schema_version": "1", "dataset_version": VERSION,
            "provenance": {"source_url": SOURCE, "download_url": CSV_URL, "revision": REVISION,
                           "retrieved_at": retrieved_at, "source_sha256": hashlib.sha256(raw).hexdigest(),
                           "publisher_declared_license": "MIT",
                           "freshness": "Historical snapshot; not a current or complete LeetCode catalogue.",
                           "license_note": "Publisher declaration, not independent clearance of upstream rights."},
            "statistics": {"problem_count": len(rows), "premium_count": sum(p["paid_only"] for p in rows),
                           "difficulty_counts": dict(sorted(Counter(p["difficulty"] for p in rows).items())),
                           "topic_count": len({t for p in rows for t in p["topics"]}),
                           "unreviewed_count": len(rows)}, "problems": rows}


def prepare_request(request: dict, catalogue: dict, curation: dict) -> dict:
    """Join explicitly reviewed concepts/estimates to metadata before planning.

    Premium questions are excluded unless the caller opts in. Unclassified
    questions never masquerade as concept-reviewed DSA material. No topic-tag
    conversion or automatic prerequisite inference is performed.
    """
    if type(request.get("include_paid", False)) is not bool:
        raise ValueError("include_paid must be a boolean")
    if catalogue.get("schema_version") != "1" or curation.get("schema_version") != "1":
        raise ValueError("unsupported catalogue or curation schema")
    if not curation.get("version") or not catalogue.get("dataset_version"):
        raise ValueError("catalogue and curation versions are required")
    by_id = {p["id"]: p for p in catalogue["problems"]}
    if len(by_id) != len(catalogue["problems"]):
        raise ValueError("catalogue contains duplicate canonical IDs")
    mappings = curation.get("problems", {})
    if not isinstance(mappings, dict) or set(mappings) - by_id.keys():
        raise ValueError("curation must map known canonical IDs")
    selected = []
    completed = set(request.get("completed_problem_ids", []))
    for identity, mapping in mappings.items():
        if not isinstance(mapping, dict) or not {"concepts", "estimated_minutes"} <= mapping.keys():
            raise ValueError(f"curation is missing concepts or estimates for {identity}")
        # Proposed mappings wait for owner review and are never planned.
        if mapping.get("confidence", "reviewed") != "reviewed":
            continue
        problem = by_id[identity]
        if problem["paid_only"] and not request.get("include_paid", False) and identity not in completed:
            continue
        selected.append({"id": identity, "title": problem["title"], "url": problem["url"],
                         "concepts": mapping["concepts"], "estimated_minutes": mapping["estimated_minutes"],
                         "prerequisite_ids": mapping.get("prerequisite_ids", [])})
    if not selected:
        raise ValueError("no reviewed, accessible problems are available")
    return {**request, "dataset_version": f"{catalogue['dataset_version']}/{curation['version']}",
            "problems": selected}


def main():
    parser = argparse.ArgumentParser(description="Normalize the pinned LeetCode metadata CSV")
    parser.add_argument("csv", type=Path)
    parser.add_argument("--retrieved-at", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        raw = args.csv.read_bytes()
        if hashlib.sha256(raw).hexdigest() != SOURCE_SHA256:
            raise ValueError("CSV checksum does not match the pinned source; review a new source revision explicitly")
        catalogue = import_csv(raw, args.retrieved_at)
        args.output.write_text(json.dumps(catalogue, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    except (ValueError, OSError) as error:
        print(f"Import failed: {error}", file=sys.stderr)
        return 2
    print(json.dumps(catalogue["statistics"], indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
