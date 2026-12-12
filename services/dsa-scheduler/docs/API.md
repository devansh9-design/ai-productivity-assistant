# Local planning API, version 1

The FastAPI adapter exposes the pure planning core plus a student-scoped SQLite
ledger for attempts, adaptive proposals and study-scope confirmation. It never
writes to Google Calendar. See [PROGRESS.md](PROGRESS.md) for the persistent
workflow and its trusted-service boundary. These standalone checks do not verify
the host app's UI integration or a production deployment.

## Start locally

From the scheduler folder in PowerShell, preferably in a virtual environment:

```powershell
python -m pip install -e ".[api,test]"
$env:PYTHONPATH = "$PWD/src"
$env:DSA_API_KEY = python -c "import secrets; print(secrets.token_urlsafe(32))"
python -m uvicorn dsa_scheduler.api:app --host 127.0.0.1 --port 8001
```

Keep the generated key in that shell or a secret manager. The same shell can
use it in requests below. Never put it in a `NEXT_PUBLIC_` variable. The service
does not load `.env` automatically. A missing key disables planning routes with
503; keys shorter than 32 characters are rejected at startup. Configure
`DSA_DATA_DIR` when running outside the source checkout or with an installed
wheel; it must contain `leetcode-catalogue.json`, `curation.json`, and `sheets/`.
The editable install above uses the checkout's data automatically.

Interactive docs: http://127.0.0.1:8001/docs. Select **Authorize**, enter the
bearer key, and execute a request. The machine-readable contract is served at
`/openapi.json` and saved in `docs/openapi.json` for future client generation.

## Routes

| Route | Purpose | Input |
| --- | --- | --- |
| `GET /health` | Process health and whether planning is configured | None; unauthenticated |
| `GET /v1/sheets` | Three imported sheet IDs, versions and counts | Bearer token |
| `POST /v1/plans` | Plan from an explicitly supplied problem catalogue | `examples/request.json` |
| `POST /v1/plans/leetcode` | Use the real metadata and starter concept overlay | `examples/leetcode-request.json` |
| `POST /v1/plans/sheet` | Use one imported sheet, preserving source order | `examples/sheet-request.json` |
| `POST /v1/attempts` | Record a self-reported attempt idempotently | `AttemptRequest` and student header |
| `GET /v1/progress` | Student's unique solved counts and attempts | Student header |
| `POST /v1/proposals` | Preview and save an adaptive study scope | `StudyRequest` and student header |
| `POST /v1/proposals/{id}/confirm` | Confirm a draft against its history/version | Student header |
| `GET /v1/sessions?day=YYYY-MM-DD` | Confirmed study sessions | Student header |
| `GET /v1/upcoming?goal_id=&from_day=` | One goal's confirmed sessions from a date on | Student header |
| `POST /v1/sessions/{id}/changes` | Preview cancelling or moving one confirmed session | `SessionChangeRequest` and student header |
| `POST /v1/session-changes/{id}/confirm` | Apply a previewed change against the goal version | `ChangeConfirmRequest` and student header |
| `GET /v1/concepts` | Targetable concepts (reviewed mappings only) with their family | Bearer token |
| `GET /v1/coverage` | Reviewed, awaiting-review and gap report per family | Bearer token |
| `GET /v1/student-data` | Export student's scheduler data | Student header |
| `DELETE /v1/student-data` | Delete student's scheduler data | Student header |

All `/v1/` routes require `Authorization: Bearer <key>`. The sheet selector is
an allowlist, never a filesystem path or arbitrary download URL. Imported data
is loaded from server-owned files once per process. Restart to load a new snapshot.

```powershell
$headers = @{ Authorization = "Bearer $env:DSA_API_KEY" }
Invoke-RestMethod -Uri 'http://127.0.0.1:8001/v1/sheets' -Headers $headers
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8001/v1/plans/leetcode' -Headers $headers -ContentType 'application/json' -InFile 'examples/leetcode-request.json'
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8001/v1/plans/sheet' -Headers $headers -ContentType 'application/json' -InFile 'examples/sheet-request.json'
```

## Validation and responses

- Strict JSON types and unknown-field rejection: `true`, `"42"`, and `42.5`
  cannot masquerade as an integer seed. Dates are canonical `YYYY-MM-DD` strings.
- At most 1 MiB of actual request-body bytes, including chunked bodies; at most
  1,000 supplied problems, 1,000 selections/estimates, and 100 target concepts.
- A planning window of 1–366 inclusive dates and at most 366 daily budgets.
  Daily capacity is 0–1,440 minutes; study estimates are 1–1,440 minutes.
- Prerequisite cycles/unknown identities, missing estimates and inaccessible
  selected problems are validation failures, not silent omissions.
- An impossible budget returns **200 with `feasible: false`**, uncovered scope
  and alternatives. It is a valid proposal result, not a server error.
- Structural/semantic invalid input returns **422**. Excess bodies return
  **413**; missing/incorrect credentials **401**; missing server key **503**.
- The three `/v1/plans*` endpoints remain stateless. The study workflow uses
  persisted attempts/proposals with idempotent attempt UUIDs and confirmation.
  Conflicts with newer history or confirmed versions return **409**.

Concept coverage: all 181 problem mappings are reviewed and planned; any new
`proposed` ones wait for review (`docs/CONCEPT_REVIEW.md`) and known gaps are listed by
`GET /v1/coverage`. Targeting a concept with no reviewed problem returns 422. Sheet planning
needs study estimates; lessons and contests are not scheduled.
The returned `source_sheet_scope` distinguishes an explicit subset from all unique
practice problems. See `data/SHEETS.md` for the incomplete Babbar snapshot and
unresolved identities. API wrapping does not expand those underlying capabilities.

The service binds to loopback in the documented command, accepts local Host
headers, and enables no cross-origin browser access. Public hosting still needs
a reviewed deployment configuration, end-user authentication/authorization,
concurrency controls and verification of the host app's integration. A persisted
daily request quota exists (`DSA_REQUESTS_PER_DAY`, default 1000 per trusted
identity, UTC days); it is not an end-user authentication mechanism. The shared key is
service authentication; it does not identify individual students.

## Verify and update the contract

```powershell
$env:PYTHONPATH = "$PWD/src"
python -m unittest discover -s tests -v
python -c "import json; from pathlib import Path; from dsa_scheduler.api import app; Path('docs/openapi.json').write_text(json.dumps(app.openapi(), indent=2) + '\n', encoding='utf-8')"
```

Regenerate the OpenAPI snapshot only after an intentional API contract change.
Tests check HTTP/core parity for all three planning routes, typed errors,
authentication, request limits, sheet/access handling and the OpenAPI snapshot.
Without the API extras, HTTP tests are explicitly skipped while core tests run.
