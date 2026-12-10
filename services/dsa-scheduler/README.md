# DSA Scheduler

Complete architecture, implementation status, repository inventory and remaining
delivery plan: [docs/MASTER_PLAN.md](docs/MASTER_PLAN.md).

Independent Python planning core for the AI Productivity Assistant. This folder
can be moved into its own repository without importing any Next.js code. It is
currently tracked by the parent repository, with no nested Git repository.

## Run

Python 3.11 or later. The core and its tests use the standard library. HTTP
adapter tests require the optional `api,test` extras. On Windows,
Python may require the `tzdata` package if the machine has no IANA timezone database.

From this directory in PowerShell:

```powershell
$env:PYTHONPATH = "$PWD/src"
python -m unittest discover -s tests -v
python -m dsa_scheduler examples/request.json
```

Optionally install as a package with `python -m pip install -e .`, then run
`dsa-scheduler examples/request.json` without setting PYTHONPATH.

## What works in this first slice

- A versioned JSON input/output contract, demonstrated in `examples/request.json`.
- Ordered sheet mode: explicitly supplied sheet IDs preserve order and membership.
- Custom mode: target-concept selection with seeded tie-breaking and prerequisite ordering.
- Date-specific DSA budgets, revision-time reservation, and completed-problem exclusion.
- Validation of canonical identities, prerequisite cycles, dates and timezone.
- Incomplete-plan diagnostics and alternatives, without silently changing the scope.

`feasible` means the generated proposal covers the requested scope under the
supplied estimates. A false result is a heuristic failure to fit the scope,
not a mathematical proof that no alternative arrangement exists. In sheet
mode, scope is the ordered sheet membership; `uncovered_concepts` is reported
separately. In custom mode, scope is the requested target concepts.

Estimates are supplied by the caller and must include intended learning and
practice time. Revision reserves are rounded up per day. Unlisted dates have
no DSA capacity. Problems are atomic sessions; long problems are left out rather
than silently shortened. Prior prerequisites can be scheduled earlier on the
same day. Actual mastery must be evaluated from attempts before replanning.

`examples/request.json` remains **synthetic demo data**. A real historical
LeetCode metadata snapshot is now available in `data/leetcode-catalogue.json`,
with a separate concept overlay (`data/curation.json`, 123 reviewed and 58 proposed
mappings) grouped by `data/taxonomy.json`; see [docs/CONCEPT_REVIEW.md](docs/CONCEPT_REVIEW.md). See [data/SOURCES.md](data/SOURCES.md)
for provenance, counts, reproducible import commands and coverage limitations.
Striver, Love Babbar and competitive-programming source snapshots are imported
separately; see [data/SHEETS.md](data/SHEETS.md) for counts, caveats and a runnable
ordered-sheet example. Practice membership is separate from lessons and contests.
Local planning and tests need no external account, credentials or network calls.

Run the real-data example:

```powershell
python -m dsa_scheduler examples/leetcode-request.json --catalogue data/leetcode-catalogue.json --curation data/curation.json
```

## Hosting

Production runs on Vercel with data in Supabase Postgres; see
[docs/HOSTING.md](docs/HOSTING.md). Local runs keep using a SQLite file.

## Integration boundary

The local FastAPI adapter is implemented with typed request/response models,
bearer authentication and bounded inputs. See [docs/API.md](docs/API.md) for
installation, local launch commands, example requests and the OpenAPI contract.

The host app supplies time allocated specifically to DSA, after other goals,
classes, commitments and calendar events. This module returns draft study
assignments by date. The existing app previews/confirms proposals, creates tasks
idempotently, and places sessions at clock times. It remains the only calendar
writer. No changes to the app's database or production routes are made here.

Problem identity should be canonical (`platform:id`), with ordered sheet
membership stored separately. A study session can contain problem assignments;
session completion and successful problem attempts must be separate records.
Snapshot dataset version, seed, input and algorithm version for reproducibility.

## Next milestones

1. All four source options now have metadata snapshots/importers. Verify the
   incomplete Babbar community snapshot against a first-party export, review
   unresolved URL identities and alternate-platform mappings, and maintain versions.
2. Curate concept mappings and prerequisites, including missing classifications,
   premium flags, topic difficulty and user-specific estimate calibration.
3. Typed FastAPI routes and schemas are implemented and tested locally. Per-user
   authentication, quotas and public deployment remain follow-up work; the core
   remains independently testable without API dependencies.
4. Attempt history, revision/retry assignments and adaptive proposals are now
   implemented and regression-tested. See [docs/PROGRESS.md](docs/PROGRESS.md).
   Confirmed sessions can be cancelled or moved through a previewed, versioned change.
5. Integrate proposal confirmation with the app. Do not double-count routine
   metrics, manually entered totals and individual problem completions.
6. Benchmark the heuristic before adding OR-Tools or LLM assistance. Gemini can
   explain proposals later; valid schedules must not depend on an LLM response.

The list distinguishes implemented steps from follow-up work. SMTP setup
and live email-flow checks remain deferred in the parent launch checklist.
