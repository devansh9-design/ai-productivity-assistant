"""Versioned concept taxonomy and coverage reporting.

A concept counts as covered only through a *reviewed* problem mapping. Proposed
mappings are kept, with their provenance, for owner review but never planned.
Topic tags are never converted into concepts.
"""

CONFIDENCE = ("reviewed", "proposed")


def label(concept):
    return concept.replace("_", " ").capitalize()


def validate(curation, taxonomy, catalogue):
    """Raise ValueError on any inconsistency, so a bad data file stops startup."""
    if taxonomy.get("schema_version") != "1" or not taxonomy.get("version"):
        raise ValueError("unsupported taxonomy schema or missing version")
    if curation.get("taxonomy_version") not in (None, taxonomy["version"]):
        raise ValueError("curation was built for a different taxonomy version")
    titles = {p["id"]: p["title"] for p in catalogue["problems"]}
    family_of = {}
    for family in taxonomy["families"]:
        for concept in family["concepts"]:
            if concept in family_of:
                raise ValueError(f"concept {concept} is in more than one family")
            family_of[concept] = family["id"]
    mappings = curation["problems"]
    for identity, mapping in mappings.items():
        if mapping.get("confidence", "reviewed") not in CONFIDENCE:
            raise ValueError(f"{identity} has an unknown confidence")
        if "title" in mapping and titles.get(identity) != mapping["title"]:
            raise ValueError(f"{identity} title does not match the catalogue")
        for concept in mapping["concepts"]:
            if concept not in family_of:
                raise ValueError(f"{identity} concept {concept} is not in the taxonomy")
        for parent in mapping.get("prerequisite_ids", []):
            if parent not in mappings:
                raise ValueError(f"{identity} prerequisite {parent} is not mapped")
            # Planning uses reviewed mappings only, so their prerequisites must be reviewed too.
            if _reviewed(mapping) and not _reviewed(mappings[parent]):
                raise ValueError(f"reviewed {identity} depends on unreviewed {parent}")
    _check_acyclic(mappings)
    unused = set(family_of) - {c for m in mappings.values() for c in m["concepts"]}
    if unused:
        raise ValueError(f"taxonomy concepts without any mapping: {sorted(unused)}")


def _reviewed(mapping):
    return mapping.get("confidence", "reviewed") == "reviewed"


def _check_acyclic(mappings):
    state = {}

    def visit(identity, path):
        if state.get(identity) == "done":
            return
        if state.get(identity) == "active":
            raise ValueError(f"prerequisite cycle through {identity}")
        state[identity] = "active"
        for parent in mappings[identity].get("prerequisite_ids", []):
            visit(parent, path + [parent])
        state[identity] = "done"

    for identity in mappings:
        visit(identity, [identity])


def reviewed_concepts(curation):
    return sorted({c for m in curation["problems"].values() if _reviewed(m) for c in m["concepts"]})


def concept_list(curation, taxonomy):
    """Concepts a student can target: reviewed coverage only, with their family."""
    family = {c: f for f in taxonomy["families"] for c in f["concepts"]}
    return [{"id": c, "label": label(c), "family": family[c]["id"], "family_label": family[c]["label"]}
            for f in taxonomy["families"] for c in f["concepts"] if c in set(reviewed_concepts(curation))]


def coverage(curation, taxonomy):
    """Per family: which concepts are planned (reviewed), waiting for review, and the known gaps."""
    counts = {}
    for mapping in curation["problems"].values():
        key = "reviewed" if _reviewed(mapping) else "proposed"
        for concept in mapping["concepts"]:
            counts.setdefault(concept, {"reviewed": 0, "proposed": 0})[key] += 1
    families = []
    for family in taxonomy["families"]:
        concepts = [{"id": c, "label": label(c),
                     "status": "reviewed" if counts[c]["reviewed"] else "awaiting_review",
                     "reviewed_problems": counts[c]["reviewed"], "proposed_problems": counts[c]["proposed"]}
                    for c in family["concepts"]]
        families.append({"id": family["id"], "label": family["label"], "concepts": concepts,
                         "reviewed_concepts": sum(c["status"] == "reviewed" for c in concepts)})
    mappings = curation["problems"].values()
    return {"taxonomy_version": taxonomy["version"], "curation_version": curation["version"],
            "reviewed_problems": sum(_reviewed(m) for m in mappings),
            "proposed_problems": sum(not _reviewed(m) for m in mappings),
            "families": families, "gaps": taxonomy["gaps"],
            "note": "Only reviewed mappings are planned. Gaps and concepts awaiting review are not covered, "
                    "and topic tags are not treated as concepts."}
