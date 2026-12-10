-- Issue #16: plan tomorrow's day the evening before.
--
-- Planning tomorrow creates tomorrow's routine tasks, but must not mark
-- today's unfinished routine sessions as missed: today isn't over yet.
-- materialize_routine_tasks gains p_missed_before (default p_date): only
-- routine tasks from days before it are marked missed. It is capped at
-- p_date, so a session is never marked missed on or after its own day.
-- Calls with p_date alone behave exactly as before.

drop function if exists public.materialize_routine_tasks(date);

create or replace function public.materialize_routine_tasks(p_date date, p_missed_before date default null)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_created integer;
  v_missed_before date;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if p_date is null then
    raise exception 'A date is required' using errcode = '22023';
  end if;
  v_missed_before := least(coalesce(p_missed_before, p_date), p_date);

  insert into public.tasks (user_id, goal_id, routine_id, occurrence_date, title, description, category,
                            status, priority, estimated_minutes, energy_level, due_date)
  select v_user, r.goal_id, r.id, p_date, r.title, 'From your routine' || coalesce(' for ' || g.title, '') || '.', g.category,
         'todo', r.priority, r.minutes, r.energy_level, p_date
  from public.routines r
  left join public.goals g on g.id = r.goal_id
  where r.user_id = v_user
    and r.active
    and extract(isodow from p_date)::smallint = any (r.days_of_week)
    and p_date >= r.start_date
    and (r.end_date is null or p_date <= r.end_date)
    and (r.goal_id is null or g.status = 'active')
  on conflict (routine_id, occurrence_date) where routine_id is not null do nothing;
  get diagnostics v_created = row_count;

  update public.tasks
  set status = 'skipped',
      status_reason = 'Missed: the routine''s day passed without it being done.'
  where user_id = v_user
    and routine_id is not null
    and occurrence_date < v_missed_before
    and status in ('todo', 'deferred')
    and (due_date is null or due_date < v_missed_before);

  return v_created;
end;
$$;

revoke execute on function public.materialize_routine_tasks(date, date) from public, anon;
grant execute on function public.materialize_routine_tasks(date, date) to authenticated;
