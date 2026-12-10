-- Storage for the DSA scheduler service (services/dsa-scheduler).
--
-- The scheduler keeps each student's attempts, plan proposals, goal versions,
-- session changes and request quota here instead of in a SQLite file, so it
-- can run on a host without a durable disk. It connects as its own login role,
-- dsa_scheduler, which can reach only this schema.
--
-- The schema is not exposed through the Data API, and anon/authenticated get
-- no privileges on it: students reach this data only through the app's
-- /api/dsa route, which calls the scheduler with the student's id.
--
-- The role is created without a password, so it cannot log in until the
-- owner sets one (see services/dsa-scheduler/docs/HOSTING.md).

create schema if not exists dsa;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'dsa_scheduler') then
    create role dsa_scheduler login noinherit;
  end if;
end
$$;

alter role dsa_scheduler set search_path = dsa;
alter role dsa_scheduler set statement_timeout = '15s';

revoke all on schema dsa from public;
grant usage on schema dsa to dsa_scheduler;

create table if not exists dsa.attempts (
  seq bigint generated always as identity primary key,
  student text not null,
  attempt_id text not null,
  payload text not null,
  unique (student, attempt_id)
);
create index if not exists attempts_student_seq_idx on dsa.attempts (student, seq);

create table if not exists dsa.proposals (
  student text not null,
  id text not null,
  goal text not null,
  base_version integer not null,
  confirmed integer not null default 0 check (confirmed in (0, 1)),
  payload text not null,
  primary key (student, id)
);

create table if not exists dsa.versions (
  student text not null,
  goal text not null,
  version integer not null,
  primary key (student, goal)
);

create table if not exists dsa.session_changes (
  student text not null,
  id text not null,
  goal text not null,
  session_id text not null,
  base_version integer not null,
  confirmed integer not null default 0 check (confirmed in (0, 1)),
  created_at text not null,
  confirmed_at text,
  payload text not null,
  primary key (student, id)
);

create table if not exists dsa.quota (
  subject text not null,
  day text not null,
  count integer not null,
  primary key (subject, day)
);

-- Only the scheduler role may read or write. RLS is on as a second guard in
-- case the schema is ever exposed; the scheduler's own policy allows its role.
do $$
declare
  t text;
begin
  foreach t in array array['attempts', 'proposals', 'versions', 'session_changes', 'quota'] loop
    execute format('revoke all on dsa.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on dsa.%I to dsa_scheduler', t);
    execute format('alter table dsa.%I enable row level security', t);
    execute format('drop policy if exists scheduler_only on dsa.%I', t);
    execute format('create policy scheduler_only on dsa.%I for all to dsa_scheduler using (true) with check (true)', t);
  end loop;
end
$$;
