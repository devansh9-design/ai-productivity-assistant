# LeetCode metadata snapshot

- Publisher: kaysss on Hugging Face.
- Source: https://huggingface.co/datasets/kaysss/leetcode-problem-set
- Revision: `81f5c9e681bbcc6d334a17fc7d8666c9a039d7a8` (repository last modified April 13, 2025).
- Download: https://huggingface.co/datasets/kaysss/leetcode-problem-set/resolve/81f5c9e681bbcc6d334a17fc7d8666c9a039d7a8/data.csv
- Retrieved: October 25, 2026.
- CSV SHA-256: `ad3828cb457962a0aa63553cdaf07240f671074ecc95542035be6fe91604dfef`.
- Publisher-declared license: MIT, as recorded in `source-card.md`.

The publisher describes scraped LeetCode data. The license declaration is
retained as provenance, not a claim of independent clearance of upstream rights.
This import contains metadata and links only: no statements, editorials, test
cases or solutions. It makes no claim to include every current LeetCode problem.
Source `topicTags` are preserved as topics and do not become curated concepts.

## Snapshot validation

The normalized catalogue contains 3,511 unique numeric frontend IDs and unique
slugs: 871 easy, 1,821 medium and 819 hard; 711 premium problems; 71 topic labels.
No malformed or duplicate rows were found. SQL and other non-DSA material can
exist in the source; being in the catalogue does not make an item eligible for
custom DSA scheduling.

All imported items remain unreviewed in the immutable metadata snapshot.
`curation.json` (`reviewed-patterns-v3`) is a separate versioned overlay of
project-authored concept mappings, illustrative time estimates and prerequisite
edges, grouped by `taxonomy.json` (`dsa-taxonomy-v1`). Each mapping records its
`confidence` and `source`: 123 are `reviewed` and planned, 58 are `proposed` and
not planned until reviewed (see `docs/CONCEPT_REVIEW.md`). These are project
judgments, not source-provided labels or validated performance measurements.
Topic tags are never converted into concepts. Known gaps are listed in
`taxonomy.json` and reported by `GET /v1/coverage`.

## Reproduce

From the scheduler folder in PowerShell:

```powershell
./scripts/fetch-catalogue.ps1
$env:PYTHONPATH = "$PWD/src"
python -m dsa_scheduler examples/leetcode-request.json --catalogue data/leetcode-catalogue.json --curation data/curation.json
```

The script fetches the pinned CSV, checks its checksum, and runs strict import
validation. Raw downloads stay ignored; the normalized catalogue and source
card are retained. For an offline import, supply the exact pinned CSV:

```powershell
python -m dsa_scheduler.catalogue data/raw/leetcode.csv --retrieved-at 2026-10-25 --output data/leetcode-catalogue.json
```

Premium items are excluded by default when constructing a planning request.
`include_paid: true` is an explicit caller decision. The current adapter accepts
completed IDs only when they also have a curation entry; supporting arbitrary
prior history requires the later attempt-history model.

The other three sheets now have separate ordered snapshots. See [SHEETS.md](SHEETS.md)
for source versions, identity resolution, counts and limitations. None is
represented by the custom starter concept overlay.
