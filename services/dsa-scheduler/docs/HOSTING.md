# Hosting the DSA scheduler

The scheduler runs as its own Vercel project (a Python function, region
`bom1` next to the Supabase project in `ap-south-1`) and keeps its data in the
app's Supabase Postgres, in a separate `dsa` schema. It has no disk of its
own, so restarts and redeploys lose nothing.

```
browser ──► app (Vercel, Next.js) /api/dsa ──HTTPS + bearer key──► scheduler (Vercel, Python)
                 │ Supabase auth, goal ownership                        │ role dsa_scheduler
                 ▼                                                       ▼
            public schema (RLS)                                   dsa schema (scheduler only)
```

## What protects the data

- The `dsa` schema is not exposed through Supabase's Data API, and `anon` and
  `authenticated` have no privileges on it (checked in CI by
  `scripts/db-tests/dsa-scheduler.sql`).
- The scheduler connects as `dsa_scheduler`, a login role that can only read
  and write the `dsa` tables. It cannot see app tables, bypass RLS or create
  roles. It has a 15-second statement timeout.
- Every `/v1` call needs the shared `DSA_API_KEY`. The app adds the student's
  id from Supabase auth; students never call the scheduler directly.
- Writes for one student take a per-student transaction lock, so retries and
  double clicks cannot double-count or confirm twice.
- With `VERCEL` set and no `DSA_DATABASE_URL`, the scheduler refuses to start
  rather than write to a disk that resets.

## One-time setup

Secrets below are created and pasted by the owner only. Never commit them.

1. **Apply the migration** `supabase/migrations/*_dsa_scheduler_storage.sql`
   to the Supabase project. It creates the `dsa` schema and the
   `dsa_scheduler` role with no password, so the role cannot log in yet.

2. **Give the role a password.** Generate one locally:

   ```powershell
   python -c "import secrets; print(secrets.token_urlsafe(32))"
   ```

   Then, in the Supabase dashboard's SQL editor:

   ```sql
   alter role dsa_scheduler with password '<the generated password>';
   ```

3. **Build the connection string.** In the Supabase dashboard, open
   **Connect → Transaction pooler** and copy the URI. Replace the user
   `postgres.<project-ref>` with `dsa_scheduler.<project-ref>` and put the
   password from step 2 in place of `[YOUR-PASSWORD]`. It looks like:

   ```
   postgresql://dsa_scheduler.<project-ref>:<password>@aws-<n>-ap-south-1.pooler.supabase.com:6543/postgres
   ```

4. **Create the scheduler's Vercel project** from this repository with
   **Root Directory** `services/dsa-scheduler` (framework: FastAPI). Set these
   Production environment variables:

   | Variable | Value |
   | --- | --- |
   | `DSA_API_KEY` | A new value from the same `secrets.token_urlsafe(32)` command |
   | `DSA_DATABASE_URL` | The connection string from step 3 |
   | `DSA_ALLOWED_HOSTS` | The project's production domain, e.g. `dsa-scheduler-xyz.vercel.app` |

   Redeploy after setting them.

5. **Point the app at it.** In the app's Vercel project, set Production
   `DSA_SERVICE_URL` to `https://<that domain>` and `DSA_API_KEY` to the same
   key as step 4, then redeploy the app.

6. **Check it.** `https://<that domain>/health` should return
   `{"status":"ok","planning_configured":true,"storage":"postgres"}`, and the
   DSA page under a goal should load without "not connected".

## Rotating secrets

- **API key:** set a new `DSA_API_KEY` on both projects, then redeploy both.
  Requests fail with 401 between the two redeploys.
- **Database password:** run `alter role dsa_scheduler with password '…'`,
  update `DSA_DATABASE_URL` on the scheduler project, and redeploy it.

## Backups and restore

**The Supabase project is on the free plan, which has no automatic backups**
(Supabase backs up Pro plans and above daily). Scheduler backups are therefore
your own: `dsa_scheduler.backup` takes a consistent snapshot of the `dsa` tables
into one JSON file with a checksum.

**Weekly backup and drill** (about a minute). In PowerShell, from
`services/dsa-scheduler`, with the `dsa_scheduler` connection string:

```powershell
$env:DSA_DATABASE_URL = "<dsa_scheduler connection string>"
./scripts/backup-drill.ps1
```

It writes `%USERPROFILE%\dsa-backups\dsa-<date>.json`, checks production against
it, restores it into a scratch SQLite file, and checks that every student reads
back identically through the scheduler before deleting the scratch copy.
Backup files contain student data: keep them private and out of the repository,
and delete old ones you no longer need.

**Restoring after data loss.** Restore never overwrites: it refuses if any chosen
student already has scheduler data, and then writes nothing.

```powershell
$env:PYTHONPATH = "$PWD/src"
# Everyone (for an empty or rebuilt dsa schema):
python -m dsa_scheduler.backup restore --file <backup.json>
# One student whose data was lost (their app user id):
python -m dsa_scheduler.backup restore --file <backup.json> --student <user id>
```

Restore then verifies the result itself. Attempts keep their order but get new
sequence numbers, so drafts that were never confirmed must be generated again;
confirmed plans, session changes and goal versions are unaffected. Rate-limit
counters are not restored. To restore a student who was deleted on purpose, do
not: account deletion removes DSA history by design.

**Drill record.** 2026-12-10: tool round trip tested on SQLite locally and on
Postgres in CI (`tests/test_backup.py`). In production, every `dsa` row was
re-inserted under a temporary name inside a transaction, compared by checksum
(all four student tables identical) and rolled back; production was unchanged.
2026-12-13: the owner ran the first full `backup-drill.ps1` against production.
It backed up every `dsa` table, verified production against the backup, restored
it into a scratch copy with every student reading back identically, and passed.
The backup is kept outside the repository in `%USERPROFILE%\dsa-backups`. Repeat
weekly.

A single student's data can also be exported through the app (Settings → export,
which includes the DSA history) or `GET /v1/student-data`.

## Local use is unchanged

Without `DSA_DATABASE_URL`, the scheduler uses a SQLite file as before
(`DSA_DB_PATH`, default `data/runtime/history.sqlite`). To run the tests on
Postgres, set `DSA_TEST_DATABASE_URL` to a database where the migrations are
applied, connecting as `dsa_scheduler`; CI does this on every change
(`.github/workflows/dsa-scheduler.yml`).
