-- DSA scheduler storage: only the scheduler's own role can reach the dsa
-- schema. Runs in CI after every migration has been applied to a throwaway
-- Postgres (see .github/workflows/dsa-scheduler.yml). Fails if any check fails.

create temp table dsa_results (name text, ok boolean, detail text);

insert into dsa_results
select 'anon cannot use the dsa schema', not has_schema_privilege('anon', 'dsa', 'usage'), '';
insert into dsa_results
select 'signed-in users cannot use the dsa schema', not has_schema_privilege('authenticated', 'dsa', 'usage'), '';

insert into dsa_results
select format('%s has no privileges on dsa.%s', r, t),
  not (has_table_privilege(r, format('dsa.%I', t), 'select')
    or has_table_privilege(r, format('dsa.%I', t), 'insert')
    or has_table_privilege(r, format('dsa.%I', t), 'update')
    or has_table_privilege(r, format('dsa.%I', t), 'delete')), ''
from unnest(array['anon', 'authenticated']) r,
     unnest(array['attempts', 'proposals', 'versions', 'session_changes', 'quota']) t;

insert into dsa_results
select format('the scheduler can read and write dsa.%s', t),
  has_table_privilege('dsa_scheduler', format('dsa.%I', t), 'select')
  and has_table_privilege('dsa_scheduler', format('dsa.%I', t), 'insert')
  and has_table_privilege('dsa_scheduler', format('dsa.%I', t), 'update')
  and has_table_privilege('dsa_scheduler', format('dsa.%I', t), 'delete'), ''
from unnest(array['attempts', 'proposals', 'versions', 'session_changes', 'quota']) t;

insert into dsa_results
select format('row level security is on for dsa.%s', c.relname), c.relrowsecurity, ''
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'dsa' and c.relkind = 'r';

insert into dsa_results
select 'the scheduler cannot touch app tables',
  not has_table_privilege('dsa_scheduler', 'public.tasks', 'select')
  and not has_table_privilege('dsa_scheduler', 'public.goals', 'select'), '';

insert into dsa_results
select 'the scheduler role does not inherit or administer',
  not rolinherit and not rolsuper and not rolcreaterole and not rolcreatedb and not rolbypassrls, ''
from pg_roles where rolname = 'dsa_scheduler';

select (case when ok then 'PASS' else 'FAIL' end) || '  ' || name || case when ok or detail = '' then '' else '  [' || detail || ']' end from dsa_results;

do $$ begin
  if exists (select 1 from dsa_results where not ok) then
    raise exception 'DSA scheduler database tests failed';
  end if;
end $$;
