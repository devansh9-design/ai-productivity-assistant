# DSA Scheduler: complete plan and repository handoff

Status recorded October 28, 2026. This document consolidates the original intent,
implemented behavior, source limitations, verification evidence and remaining work.

## 1. Repository and delivery status

There is **one modified application repository**:

- GitHub remote: https://github.com/devansh9-design/ai-productivity-assistant
- Local checkout: `D:/ai-productivity-assistant`
- Current branch at inspection: `main`.
- Standalone scheduler: `services/dsa-scheduler/` inside this checkout.
- The scheduler has its own package, data, CLI, API, tests and documentation, but
  no separate Git repository or separately created GitHub remote.
- The working tree contains modified and untracked files. Those local changes
  must not be assumed to exist in GitHub or a deployed environment. This handoff
  does not commit, push, publish or deploy them.

Source repositories used to import sheet metadata are references, not additional
repositories modified by this work. Their provenance is in `../data/SOURCES.md`,
`../data/SHEETS.md` and `../data/sheet-sources.json`.

## 2. Product objective

A student chooses a preparation goal, a sheet or concept scope, proficiency,
deadline and the DSA time available on each date. The scheduler proposes a
realistic sequence of practice, retry and revision sessions. The student previews
and confirms the scope, records attempts, then receives updated future proposals.

The DSA service decides **what to study**. The productivity app decides **when
to study it**, alongside classes, exams, gym, other goals and calendar events.
The existing app remains the calendar writer. No DSA proposal should silently
change sheets, deadlines, budgets, confirmed commitments or completed history.

An infeasible request must show what remains uncovered and offer explicit options:
more DSA time, a later deadline or an explicitly smaller scope. A heuristic's
failure to fit work is not a mathematical proof that no arrangement exists.

## 3. Four preparation options

| Option | Imported snapshot | Scheduling policy | Known limitation |
| --- | --- | --- | --- |
| Striver A2Z | 511 memberships: 453 practice, 42 lessons, 16 contests; 437 unique practice identities | Preserve public syllabus order and grouping | Current public syllabus, not the older 455-question edition; lessons/contests retained but not scheduled |
| Love Babbar | 448 community-source memberships: 444 practice, 3 theory, 1 code link; 416 unique practice identities | Preserve topic and source order | Matches GeeksforGeeks' independent 445-row copy apart from 3 extra rows; no 450-row copy found; first-party completeness unverified |
| User-selected CP roadmap | 790 memberships across ten tiers; 709 unique identities | Preserve tier and section progression | Community competitive-programming roadmap, not an official ACM syllabus |
| Custom LeetCode | 3,511 historical metadata records; 711 premium; 71 topic labels | Curated concept coverage, prerequisites and seeded tie-breaking | April 2025 snapshot; 181 reviewed concept mappings in 27 families, 10 recorded gaps |

Imported metadata contains titles, IDs, URLs, difficulty/topics and access flags
where available. It does not include problem statements, solutions or test cases.
Publisher license declarations and missing-license cases are recorded as provenance,
not represented as independent clearance of upstream rights.

Membership and problem identity are separate. Repeated entries stay in source
snapshots; the planner assigns a canonical problem once in the selected practice
scope. Exact supported URLs map to platform IDs. Unknown slugs/URLs retain
explicitly limited identity-resolution labels. There is no fuzzy title merging
or assumed equivalence between different platforms.

## 4. Architecture and stack

```mermaid
flowchart TD
    Sources[Four metadata sources] --> Imports[Versioned imports and identity normalization]
    Imports --> Data[Catalogue, ordered memberships and curated concepts]
    Data --> Core[Pure Python selection and scheduling core]
    Attempts[Student attempt history] --> Adaptive[Revision and adaptive estimates]
    Core --> Adaptive
    Adaptive --> API[FastAPI proposal API]
    API --> Preview[Next.js preview and explicit confirmation]
    Preview --> Tasks[Confirmed sessions become daily tasks]
    Tasks --> Planner[Existing daily planner and optional Google Calendar]
    Tasks --> Attempts
```

- Existing host: Next.js, TypeScript and Supabase authentication/task storage.
- Scheduler: Python 3.11+, with a deterministic standard-library planning core.
- HTTP adapter: FastAPI and Pydantic; Uvicorn for local serving.
- Local scheduler persistence: SQLite with transactional attempts, proposals,
  confirmed versions and quota records. It requires a durable disk.
- Tests: Python unittest, FastAPI TestClient and HTTPX for HTTP coverage.
- OR-Tools and a dedicated LLM agent runtime are not implemented dependencies.
- Gemini remains an optional future explanation/interpretation layer. Correct
  schedules must not depend on generated prose.

The independent folder can move into a new repository later. A new repository
would need an explicit remote, packaging/data strategy and independent CI. Moving
it is not required for current local development.

## 5. Implemented planning behavior

The core accepts a versioned request with the dataset version, sheet/mode,
timezone, inclusive start/deadline dates, daily DSA budgets, canonical problem
records, supplied estimates, completed IDs, prerequisites, concepts and a seed.

Ordered-sheet mode preserves selected source membership order. Custom mode chooses
from curated concepts, prioritizes uncovered targets and respects prerequisites;
randomness breaks suitable ties reproducibly. Topics are not automatically
treated as concepts. Missing classifications never imply full coverage.

Daily budgets are supplied after competing commitments have been accounted for.
Unlisted dates have no capacity. Problems are atomic sessions; the planner does
not silently truncate a long problem. It reserves revision time, returns omitted
work and preserves explicit subset scope in its response.

The local recommendation rule offers the CP roadmap for competitive-programming
goals; a limited custom scope for a short budget; Striver for beginners/fundamentals;
and Babbar for broader interview practice. This is a transparent initial rule,
not a validated ranking or guarantee of feasibility. Choosing a sheet remains
an explicit student decision.

## 6. Implemented attempt, revision and adaptation loop

Attempts are self-reported solved/failed/skipped outcomes with actual minutes,
hint/editorial use, canonical problem identity, goal and local date. Stable UUIDs
make retries idempotent. Different data under an existing attempt UUID returns a
conflict. Future attempts and mismatched confirmed assignments are rejected.

Unique solved and independently solved counts remain distinct. Completing a study
task alone does not imply that the problem was solved. Student progress spans
their DSA goals without duplicating a problem for each sheet membership.

Revision spacing uses heuristic 1/3/7/14/30-day intervals. Independent solves on
different dates advance spacing; hints, editorials and failures reset it. Same-day
repeats do not advance it. Skips do not erase review evidence. Reviews use half
the adapted estimate with a five-minute minimum; latest failures get a full retry
estimate. A scheduled revision is not assumed successful without a new attempt.

Estimate adaptation requires three distinct independent practice problems and
uses up to 20 recent per-problem samples. It applies the median actual/baseline
ratio, clamped to 0.5–2.0. Confirmed-session baseline metadata prevents repeated
adaptation from feeding its own adjusted estimates back into calibration. Review
and retry durations are excluded from practice calibration.

Replanning carries missed past work forward, excludes already solved new practice,
and preserves current/future confirmed sessions. It keeps retries before dependent
practice. Unfittable reviews remain pending. Reduced budgets that conflict with
fixed sessions are visible and block confirmation; they do not silently move work.

Draft confirmation is transactional, repeatable, and checked against attempt-history
and goal versions. Changed history or a newer confirmed plan requires regeneration.
An explicit cancel/reschedule-confirmed-work flow is still pending.

## 7. HTTP contracts and persistence

Implemented service routes include:

| Area | Routes |
| --- | --- |
| Health/data | `GET /health`, `GET /v1/sheets`, `GET /v1/concepts`, `GET /v1/sheets/{sheet_id}/entries` |
| Stateless planning | `POST /v1/plans`, `POST /v1/plans/leetcode`, `POST /v1/plans/sheet` |
| Recommendation | `POST /v1/recommendations` |
| History/progress | `POST /v1/attempts`, `GET /v1/progress` |
| Adaptive scope | `POST /v1/proposals`, `POST /v1/proposals/{proposal_id}/confirm` |
| Assigned work | `GET /v1/sessions?day=YYYY-MM-DD` |
| Data lifecycle | `GET /v1/student-data`, `DELETE /v1/student-data` |

Planning contracts use strict types and reject unknown fields. Request bodies
are capped at 1 MiB; planning windows at 366 inclusive dates. The API exposes
typed validation errors and a saved OpenAPI contract. Infeasibility returns a
valid proposal with `feasible: false`; malformed requests return 422, conflicting
history/version returns 409, oversized bodies 413 and exceeded quotas 429.

All `/v1/` routes require a server bearer token. Student routes also require a
trusted `X-Student-ID` UUID. The shared key is service authentication, not end-user
authentication: the host must derive student identity from its authenticated
session and enforce ownership. Never send this key to a browser.

SQLite mutations and confirmation use transactions. Duplicate attempts,
concurrent quota consumption, restart persistence, student-scoped export/delete
and stale proposal conflicts have regression coverage.

## 8. Host application integration

The workspace contains a DSA page under `/goals/[id]/dsa`, a manager component,
an authenticated Next.js `/api/dsa` proxy, a server-only service client and
confirmed-session-to-task conversion. The route flow is verified end to end
against a running local scheduler (`app/api/dsa/route.e2e.test.ts`, two students,
in-memory Supabase scoped like RLS); it has not yet been exercised in a browser
with real accounts.

If the scheduler is unreachable, generating the day plan still succeeds without
DSA work, and the data export still downloads with a note that DSA history is
missing.

The proxy derives the student from Supabase auth, checks active goal ownership,
adds the trusted student header and keeps the service key server-side. The service
client requires HTTPS outside loopback. Confirmed sessions map to stable task IDs,
and repeated materialization ignores existing rows so outcomes are preserved.
Session completion is separate from successful problem completion. Attempt logging
also updates the corresponding study task's status/time in the host.

Remaining verification must cover the browser through both persistence systems:
goal selection, recommendations, preview, confirmation, task sync, daily placement,
attempt logging, retries after partial failures, replan, export and ownership checks.

## 9. Configuration and local use

From `services/dsa-scheduler/` in PowerShell:

```powershell
python -m pip install -e ".[api,test]"
$env:PYTHONPATH = "$PWD/src"
$env:DSA_API_KEY = python -c "import secrets; print(secrets.token_urlsafe(32))"
python -m uvicorn dsa_scheduler.api:app --host 127.0.0.1 --port 8001
```

The scheduler supports `DSA_DATA_DIR`, `DSA_DB_PATH`, `DSA_REQUESTS_PER_DAY` and
`DSA_ALLOWED_HOSTS`. Environment files are not automatically loaded by Python.
The host service client uses `DSA_SERVICE_URL` and the same server-only
`DSA_API_KEY`, both documented in the host `.env.example`.
No private values are included in this plan.

The raw CLI, catalogue CLI, import scripts and HTTP examples are documented in
the scheduler README and `API.md`. Use `PROGRESS.md` for the attempt workflow,
and `SOURCES.md`/`SHEETS.md` for reproducing source snapshots.

## 10. Verification completed

The last completed scheduler run passed **83 tests**, including the taxonomy
(`tests/test_taxonomy.py`) and confirmed-session changes
(`tests/test_session_changes.py`). The host route has 5 unit tests for session
changes and an 8-case end-to-end suite that passes against a local scheduler. Coverage includes pure
planning, source imports, identity handling, metadata-to-plan joins, HTTP/core
parity, request/authentication limits, OpenAPI consistency, attempts, assistance,
revision spacing, retries, estimate calibration, missed sessions, fixed budgets,
idempotency, persistence, concurrent writes and student isolation.

This is evidence for the standalone scheduler and API, not proof of end-to-end
app behavior, production hosting or student usability. The database/API tests
use disposable SQLite files; they do not require production data. Windows
sandbox restrictions required an elevated test run for SQLite/tempfile access
and the event loop's internal loopback socket.

## 11. Remaining delivery plan, in order

1. **Done (route level, 2026-12-10): verify host integration end to end.** Browser
   check with real accounts still outstanding. Add focused host tests, configure local
   service connectivity and exercise two student accounts. Test partial failures
   between saved attempts/confirmed scopes and task synchronization. Done when a
   student can choose, preview, confirm, study, log and replan without manual edits,
   duplicate tasks or cross-user access.
2. **Done (2026-12-10), owner-reviewed (2026-12-12): expand curated concept coverage.**
   `data/taxonomy.json` (`dsa-taxonomy-v1`) groups concepts into 27 families and
   records 10 gaps. Every mapping records `confidence` and `source`; only
   `reviewed` mappings are planned or offered as targets. The 58 expansion
   mappings were owner-reviewed on 2026-12-12 and are now planned (181 in all);
   18 estimates below the reviewed floor (easy 25, medium 40 minutes) were raised
   to it. `docs/CONCEPT_REVIEW.md` records the review and the remaining gaps.
   `GET /v1/coverage` reports it all.
   Original brief: Define a versioned taxonomy and validated
   problem/prerequisite mappings beyond the 12 starter problems. Record confidence,
   provenance and gaps. Done when supported targets have explicit reviewed coverage
   and unsupported targets remain visible rather than inferred from topic tags.
3. **Done (2026-12-13): resolve source gaps.**
   Babbar matches GeeksforGeeks' independent copy row for row apart from three
   extra rows; no 450-row copy exists in either. A reviewed free-host list
   (`access-rules.json`, owner-reviewed 2026-12-12) settles access for every Babbar
   problem; Striver's own items use the page's per-item TUF+ flag (76 paid, 86
   free, 2 trial items unverified). Two Babbar links found dead on 2026-12-12 are
   recorded as not found; since 2026-12-13 plans leave every not-found link out
   and say how many were skipped, and
   `source-reviews.json` records the `implement-strstr` rename, two LeetCode slugs
   in the CP roadmap that no longer exist, and one Babbar code link that is not an
   exercise. Re-importing the pinned sources reproduces all three sheets exactly,
   with membership and order unchanged. First-party check (2026-12-13): Love
   Babbar's own platform, CodeHelp, publishes a revised 437-problem edition, not
   the original list; 215 of our rows link to the same problems there. No
   first-party copy of the original was found, so the GeeksforGeeks-confirmed
   community snapshot stays, and the mostly paid CodeHelp edition is not
   imported. Left as is by policy: the 150 Babbar article-only
   links (no cross-platform aliases are inferred). See `data/SHEETS.md`.
   Original brief: Verify Babbar against a first-party export; review
   unknown slugs, URL-only identities, access flags and alternate-platform aliases.
   Done when the declared snapshot completeness and resolution status are accurate
   and import regeneration preserves membership/order.
4. **Done (2026-12-10): add explicit confirmed-session changes.** Cancel and move
   are previewed, then confirmed against the goal version; see `PROGRESS.md`.
   Original brief: Preview cancellation/moves, preserve
   completed history, reconcile daily tasks and reject stale concurrent changes.
   Done when a confirmed assignment can change only through an explicit, auditable
   action with stable history and no accidental calendar edits.
5. **Done: live (2026-12-10), isolation verified (2026-12-12), first backup drill passed (2026-12-13): production readiness.** Chosen: a
   Postgres adapter storing data in the app's Supabase project (`dsa` schema,
   `dsa_scheduler` role) and the service as its own Vercel Python project at
   `dsa-scheduler-devansh.vercel.app`. See `HOSTING.md`. Account deletion now
   deletes the student's scheduler data first. Verified live: `/health` reports
   Postgres storage over TLS, data routes refuse requests without the API key, and
   the production app's DSA page loads history and saves a draft proposal to
   `dsa.proposals` through the pooler as `dsa_scheduler`. Every request may land
   on a fresh function instance, so state already survives restarts. The free
   Supabase plan has no automatic backups, so `dsa_scheduler.backup` dumps,
   restores (never overwriting a student) and verifies; `scripts/backup-drill.ps1`
   runs the weekly drill. Production rows passed a rolled-back restore rehearsal
   on 2026-12-10 (`HOSTING.md`). Live two-account isolation passed on 2026-12-12:
   a test account with a confirmed plan and the owner's account each tried to
   read, plan on, confirm, cancel, move and log attempts against the other's
   goals, drafts and sessions through the production app. Every attempt was
   refused (404/422) or returned none of the other's data, and the database
   showed each account's rows only under its own id, with nothing written by
   the refused requests. The owner's first full backup drill against production
   passed on 2026-12-13; it repeats weekly.
   Original brief: Choose hosting with durable SQLite storage or implement
   a reviewed alternative persistence adapter. Verify TLS, secrets, backups/restore,
   host identity/goal authorization, quotas, concurrency limits and observability.
   Done when a restart/restore preserves state and two-user isolation remains proven.
6. **In progress (2026-12-10), real pilot not started: student pilot and estimate
   evaluation.** `dsa_scheduler.pilot` measures completion, prediction error,
   revision load and assistance for real students (`report`, numbered not named)
   and for synthetic students driven through the real planner (`simulate`). The
   simulation suggests reviews are never scheduled when a day holds one problem,
   slow students' estimates barely adjust, and missed days aren't made up; these
   are hypotheses for the real pilot, and no default has been changed. See
   `PILOT.md` for findings, the runbook and the evidence needed before tuning.
   Original brief: Run realistic weeks with missed days,
   assisted solves, difficult sessions and shrinking budgets. Measure completion,
   prediction error and revision load. Tune defaults from evidence. A sheet's
   completion count must not be represented as interview readiness or mastery.
7. **Optional later intelligence.** Add natural-language interpretation/explanations
   and benchmark OR-Tools only if heuristic evaluations show a need. These are not
   prerequisites for a deterministic scheduler release.

## 12. Separate Phase 2 launch work

The DSA extension does not automatically finish the parent app's Phase 2 release.
Remaining SMTP/URL/template dashboard setup and live signup/reset/resend tests
were explicitly deferred. Email verification is intended to be automatic after
that one-time setup. Google Calendar remains in Testing with manually enrolled
Google test users. The original student-week and release criteria still apply.

See the root `launch-checklist.md` for launch validation. Do not mark Phase 2
finished solely because build steps or scheduler tests are complete.

## 13. Code and documentation map

| Location | Responsibility |
| --- | --- |
| `services/dsa-scheduler/src/dsa_scheduler/engine.py` | Deterministic planning and feasibility |
| `.../catalogue.py`, `.../sheets.py` | Metadata normalization, ordered memberships and identity handling |
| `.../adaptive.py` | Progress, recommendations, revision/retry policy and adaptation |
| `.../history.py` | SQLite ledger, idempotency, versions, confirmations and quota |
| `.../models.py`, `.../api.py` | Typed HTTP contracts and endpoints |
| `.../__main__.py` | JSON CLI |
| `services/dsa-scheduler/data/` | Versioned metadata, concepts, source manifests/notices and snapshots |
| `services/dsa-scheduler/tests/` | Seven test modules, 68 tests at last verification |
| `services/dsa-scheduler/docs/` | Master plan, API guide, OpenAPI and adaptive workflow guide |
| `services/dsa-scheduler/examples/`, `scripts/` | Runnable requests and reproducible import commands |
| `app/(app)/goals/[id]/dsa/page.tsx`, `components/dsa-manager.tsx` | Host DSA page and interaction UI |
| `app/api/dsa/route.ts`, `lib/dsa/service.ts`, `lib/dsa/tasks.ts` | Authenticated host proxy, service calls and daily task sync |
| `app/(app)/goals/[id]/page.tsx`, `lib/plans/actions.ts`, `app/api/export/route.ts` | Goal navigation, planner hook and export integration modifications |
| `app/auth/callback/`, `components/auth-form.tsx`, `lib/auth/redirect*` | Email callback, messaging and redirect hardening |
| `components/settings/calendar-status-card.tsx`, `supabase/templates/` | Calendar tester instructions and email-template inputs |
| `README.md`, `launch-checklist.md` | Parent app documentation and deferred launch work |

This inventory describes the visible local working tree. It distinguishes the
one modified repository from imported third-party sources and from a future
separate scheduler repository that has not been created.
