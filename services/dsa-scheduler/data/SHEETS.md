# Ordered sheet imports

Imported October 25, 2026. Versions, URLs and SHA-256 checksums are recorded in
`sheet-sources.json`. The generated files in `sheets/` preserve source order and
grouping. They are source snapshots, not a claim that the named sheets never change.

| Sheet | Source entries | Practice entries | Unique problems | Other entries |
| --- | ---: | ---: | ---: | --- |
| Striver A2Z public syllabus | 511 | 453 | 437 | 42 lessons, 16 contests |
| Love Babbar community snapshot | 448 | 444 | 416 | 3 theory questions, 1 code link |
| Competitive-programming roadmap | 790 | 790 | 709 | Ten ordered tiers |

## Sources and interpretation

**Striver:** the official public page at
https://takeuforward.org/prep-hub/strivers-a2z-dsa-sheet?page=sheet.
The page advertises a 495-item progress total; its public payload contains
453 practice items plus 42 lessons, and another 16 contest entries. All 511 are
retained, with 20 top-level groups. This is the current public syllabus snapshot,
not the older 455-question sheet. We parse the page's JSON transport as data,
never execute its scripts, and preserve a compressed HTML snapshot to reproduce
the import even after the live page changes. No separate dataset license was
identified; only metadata/source links are normalized, without problem statements.
The snapshot was refreshed on 2026-12-12 so the importer can read each item's own
TUF+ (premium) flag; entries, order and groups are unchanged apart from two
renamed labels and one corrected link (entry 442, "House robber", now points to
LeetCode 213 House Robber II instead of repeating 198).

288 practice memberships resolve to numeric LeetCode IDs through the existing
catalogue, one more resolves through a reviewed LeetCode rename (`implement-strstr`
is problem 28), and 164 use their official takeUforward item IDs. Those official-item records link to the source syllabus, not to an
invented direct exercise URL. Their alternate-platform equivalence is unreviewed.

**Love Babbar:** the structured `450DSA.json` from
https://github.com/AsishRaju/450-DSA at commit
`c375f2df88067cb35ce41565d47f15539fe452f6`. This community tracker is credited by
the earlier reference https://github.com/DeepF02/DSA-450. It contains **448 rows,
not 450**, across 15 topic groups. Three rows have no exercise URL and are kept
as theory items. This is explicitly a community snapshot, not a verified
first-party export or proof of complete 450-question coverage. No repository
license was identified. We import titles, groups and links only, not solutions.

*Cross-check (2026-12-10).* GeeksforGeeks' independent copy,
https://www.geeksforgeeks.org/dsa-sheet-by-love-babbar/, has 445 rows in the same
15 topics. Compared section by section and row by row, it matches this snapshot
in order except that it lacks three rows we keep: "print all subarrays with 0
sum" (Searching & Sorting), "Find the first non-repeating character from a
stream" (LinkedList) and "Create a Graph (for practice)" (Graph). Neither copy
has 450 rows, so "450" appears to be the sheet's name rather than its exact
size. The commonly linked Google Drive PDF is only referenced by third-party
repositories; it has not been verified as Love Babbar's own export.

*First-party check (2026-12-13).* Love Babbar's own platform, CodeHelp, publishes
the sheet at https://www.codehelp.in/sheets/love-babbar-450. It is a revised
edition, not a copy of the original list: 437 problems in the same 15 topics,
many retitled (for example "Reverse the array" became "Reverse a Vector"), with
101 moved onto CodeHelp's own judge, 334 linking to GeeksforGeeks and 2 to
LeetCode. On CodeHelp, 433 of the 437 sit behind its paid plan. Compared with this
snapshot, 215 rows link to the very same GeeksforGeeks or LeetCode problem and
about 150 more have closely similar titles; the remaining rows (about 70 on
CodeHelp, 80 here) are reworded, replaced or moved to CodeHelp's judge, so
row-for-row equivalence cannot be established without manual review. No
first-party copy of the original 2020 list was found, so this community
snapshot, which GeeksforGeeks' copy confirms, stays the "classic" sheet. The
CodeHelp edition is not imported: most of it is paid, and it is a commercial
platform's own listing.

Row 329, "Create a Graph, print it (implemented code)", links to the author's
code on OneDrive rather than an exercise. `source-reviews.json` records it as a
learning item; row 330 is the matching exercise.

**Competitive programming:** the user-selected
https://github.com/me-jain-anurag/competitive-programming-roadmap at commit
`8edd19bf0fc11577725cd8b4d6e57d671f687257`, using only the ten `tier_*.md` files
in tier order and preserving section order within each. Its repository declares
MIT; the license notice is retained in `source-notices/cp-LICENSE.txt`.
This is a community roadmap, not an official ACM syllabus. It has 790 practice
memberships and 709 unique URL/platform identities in this snapshot, rather than
the approximate count from the original planning conversation. Only problem
titles, links, tier and section names are normalized; explanatory prose is not imported.

## Identity and scope rules

- Source membership IDs and positions remain distinct even when a question is
  repeated. Repetition counts are 16 for Striver, 28 for Babbar and 81 for CP.
- Numeric LeetCode IDs use the existing catalogue. Exact URL patterns identify
  Codeforces, CSES, SPOJ, AtCoder, USACO, Yosupo and GFG problem identities.
- Unknown LeetCode slugs are marked `slug_only`; other unknown URLs receive a
  stable URL-hash identity marked `url_only`. These are not invented numeric IDs.
- `source-reviews.json` holds exact, evidenced corrections only: LeetCode slug
  renames (`implement-strstr` is problem 28, marked `reviewed_alias`), slugs that
  no longer exist (listed under each sheet's `not_found`), and source rows that
  are not exercises. Planning leaves `not_found` problems out, since they cannot
  be studied, and lists them in the plan's `source_sheet_scope.skipped_not_found`.
- Access: the LeetCode catalogue decides premium status. Striver's own items carry
  the page's per-item premium flag (`source_flag`): 76 are TUF+ and count as paid,
  86 are free, and 2 trial items stay `unverified`. Otherwise a problem is
  free only when its host is listed in `access-rules.json` (`platform_rule`);
  anything else stays `unverified` and needs explicit approval. LeetCode is never
  listed there, and neither is takeuforward.org, whose page mixes free and TUF+
  items. The list was owner-reviewed on 2026-12-12. Each sheet's statistics count
  problems by access basis.
- There is no fuzzy title matching or assumed equivalence between platforms.
  An imported URL is source evidence, not a live availability check.
- Concept labels and prerequisites remain unreviewed. Topic/tier headings do
  not become inferred concept mastery or prerequisite graphs.

## Planning

```powershell
$env:PYTHONPATH = "$PWD/src"
python -m dsa_scheduler examples/sheet-request.json --sheet data/sheets/competitive-programming-roadmap.json
```

The example explicitly selects one membership (Two Sum) and supplies an
illustrative 25-minute study estimate. Its output says `explicit_subset`, not
that the entire roadmap was completed. For your own request, provide estimates
for each selected canonical ID. Leave out `selected_entry_ids` to request all
unique practice problems; when present, selection preserves the source's order.

Lessons and contests remain visible in the source manifest but are not yet
scheduled. Repeated canonical problems are scheduled once; all memberships
remain stored. The output reports that scope. Known premium problems require
`include_paid: true`; unknown access flags require `include_unknown_access: true`.
Neither access approval nor missing estimates are silently guessed.

## Rebuild

```powershell
./scripts/fetch-sheets.ps1
python -m dsa_scheduler.sheets
python -m unittest discover -s tests -v
```

GitHub files are pinned to immutable commits; Striver uses the retained compressed
snapshot. Raw downloads are ignored. Checksums are verified before parsing, and
all sources are parsed before outputs are written. A future refresh must be
reviewed as a new version. The parser intentionally fails on unexpected formats
instead of producing a silent partial import.
