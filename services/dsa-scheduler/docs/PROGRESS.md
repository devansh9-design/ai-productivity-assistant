# Attempt history, revisions and adaptive replanning

Implemented and regression-tested for the standalone scheduler, October 28, 2026.
Outcomes are self-reported: the service does not grade code or verify submissions
with LeetCode. Task completion and routine metrics do not create solved attempts.

## Persistent attempt history

`POST /v1/attempts` records an immutable attempt with a UUID, goal, canonical
problem ID, local attempt date/timezone, outcome (`solved`, `failed`, `skipped`),
minutes spent, the original session estimate, and hint/editorial use. Solved and
failed attempts require positive time; skipped attempts may have zero time.
Unknown problems, future dates and mismatched confirmed sessions are rejected.
UUID spelling is canonicalized before persistence.

A repeated attempt UUID with identical input is safe to retry and counts once.
Different data under that UUID returns 409; use a new UUID for a separate attempt.
Assisted solves count toward unique solved problems, but not independently solved
problems. Progress counts are per student across DSA goals, never per task or sheet.

SQLite persists attempts, proposal snapshots and confirmations across restarts.
`DSA_DB_PATH` selects the file; the default is `data/runtime/history.sqlite`.
Database files are ignored by Git. Use a durable disk and back up SQLite/WAL
consistently. Ephemeral/serverless filesystem hosting is not supported by this adapter.

## Revision policy

Independent solves on distinct dates advance heuristic intervals of 1, 3, 7, 14
and 30 days. Hint/editorial use or failure resets spacing to one day. Same-day
repeat solves do not advance the interval. Skipped attempts do not erase existing
review evidence. These rules are transparent starting defaults, not a diagnosis
of mastery or a claim of an optimal learning schedule.

The planner creates actual revision/retry sessions due within the requested
horizon. Successful problems receive a review budget of half their adapted
estimate, with a five-minute minimum. A latest failed attempt receives a full
retry estimate, even if the problem was solved earlier. A scheduled review is
not presumed successful: the next interval advances only after an actual attempt.

Reviews are considered by due date. The configured revision percentage is a
target, and one due review per day may use additional available DSA time so an
atomic review can fit. Total capacity is still respected. Reviews that cannot fit
remain `pending_reviews`, making `feasible` false. With zero revision allocation,
reviews remain pending; they are not silently discarded. Future reviews outside
the horizon are recomputed from stored attempts in later proposals.

## Adaptation and preservation

Estimates use the median actual/baseline ratio from the latest independent
practice solve for each of up to 20 distinct problems in the selected catalogue.
At least three distinct problems are required; otherwise the multiplier stays 1.
The multiplier is clamped to 0.5–2.0. Recorded session metadata retains the
unadapted baseline to avoid feeding a previously adapted estimate back into itself.
Revision/retry durations are excluded from practice calibration. For standalone
attempts without a confirmed session, the caller-supplied estimate is the baseline.

Replanning excludes solved problems from new practice, preserves current/future
confirmed sessions, and carries missed past practice back into the remaining
scope. Confirmed retries are not duplicated as new practice. Descendants cannot
move before a fixed or newly scheduled prerequisite retry; within a day, locked
work and retries precede new practice. The host app handles actual clock times.

If a new budget is smaller than fixed work, the proposal reports
`locked_budget_conflicts` and cannot be confirmed. It does not silently shorten
or move confirmed sessions. Completed history is retained. Changing confirmed
work requires a later explicit rescheduling/cancellation flow; that is not part
of this release.

## Preview and confirmation

`POST /v1/proposals` accepts a goal, an explicitly selected sheet, future/current
planning window, date budgets, level and optional subset/concepts. A sheet
recommendation alone never changes the chosen sheet. Sheet estimates use the
explicit `default_estimated_minutes` baseline; custom starter estimates also
apply the configured level factor before performance calibration.

The draft is persisted but does not become assigned work until
`POST /v1/proposals/{proposal_id}/confirm`. Confirmation is transactional and safe
to repeat. A changed attempt history or newer confirmed goal version returns 409
and requires a new preview. Proposal identity includes the history revision, so
regenerating after an attempt can always produce a fresh confirmable proposal.
Draft/confirmed state is included in student-data exports.

`GET /v1/sessions?day=YYYY-MM-DD` returns confirmed sessions with stable IDs and
goal IDs. Recording a linked attempt must match the student, goal, problem, date
and confirmed estimate. `GET /v1/progress` returns attempts and unique progress;
`GET /v1/student-data` exports the ledger; `DELETE /v1/student-data` removes only
the requested student's ledger, proposals, versions and quota records.

## Changing confirmed sessions

A confirmed session changes only through an explicit, two-step action:

1. `POST /v1/sessions/{session_id}/changes` with `action` `cancel` or `move`
   (plus `new_date`) previews the change. Nothing changes yet. The preview shows
   the session, its replacement for a move, and the minutes already confirmed on
   the target day.
2. `POST /v1/session-changes/{change_id}/confirm`, naming the same `session_id`,
   applies it. Confirmation is transactional and safe to repeat.

Rules:

- Past sessions, and sessions with a recorded attempt, cannot be changed; their
  history is kept.
- A move must be to today or later, and a practice session must stay on or after
  its confirmed prerequisites and on or before its confirmed dependents.
- Each confirmation bumps the goal version, so a preview or proposal made before
  another confirmed change returns 409 and must be made again.
- A move gives the session a new ID on its new date (`moved_from_session_id`
  links back); the old ID stops accepting attempts. A cancelled problem can be
  proposed again at the next replan.
- Every change, with its preview time and confirmation time, is kept and
  exported under `session_changes`, and deleted with the student's data.

The host app refuses a change if the session's task in Today is already
completed or skipped. If the task is still to do, it is marked skipped with the
reason ("DSA session cancelled" or "DSA session moved to …") rather than deleted,
so its history and any calendar event are left alone. The moved session gets its
own task on its new date.

## Calling the API

All `/v1/` routes require the server bearer key. Student-history routes also need
`X-Student-ID: <uuid>`, supplied by the authenticated host application. This is a
trusted-service boundary: a caller with the shared key can select student headers.
It is not safe to give that key to browsers or treat the header as end-user auth.
Public deployment still requires the host's ownership checks and deployment review.

```powershell
$headers = @{ Authorization = "Bearer $env:DSA_API_KEY"; 'X-Student-ID' = '11111111-1111-4111-8111-111111111111' }
$attempt = @{
  attempt_id = [guid]::NewGuid().ToString()
  goal_id = '22222222-2222-4222-8222-222222222222'
  problem_id = 'leetcode:1'
  attempt_date = (Get-Date -Format 'yyyy-MM-dd')
  timezone = 'Asia/Kolkata'
  outcome = 'solved'
  minutes = 25
  estimated_minutes = 25
  used_hint = $false
  used_editorial = $false
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8001/v1/attempts' -Headers $headers -ContentType 'application/json' -Body $attempt
Invoke-RestMethod -Uri 'http://127.0.0.1:8001/v1/progress' -Headers $headers
```

No application UI behavior or live production deployment is verified by these
standalone tests. They cover attempt idempotency, assisted solves, spacing,
retries, missed sessions, estimate baselines, fixed-budget conflicts, transactional
confirmation, stale drafts, persistence, concurrent writes and student isolation.
