-- DSA practice is opt-in. Students who don't practise DSA never see the DSA planner,
-- and the daily planner only contacts the DSA scheduler for those who turned it on.
--
-- dsa_goal_id is the goal the DSA planner is attached to; it is cleared if that goal
-- is deleted, and the app creates a new one the next time the student opens DSA.

alter table public.profiles
  add column if not exists dsa_enabled boolean not null default false,
  add column if not exists dsa_goal_id uuid references public.goals(id) on delete set null;

comment on column public.profiles.dsa_enabled is
  'True when the student turned on DSA practice; shows the DSA page and syncs DSA sessions into plans.';
comment on column public.profiles.dsa_goal_id is
  'The goal the DSA planner uses. Null until DSA is turned on, or after that goal is deleted.';

-- Students who already used the DSA planner keep it, attached to the goal they used.
-- dsa.proposals has no timestamp, so the goal with the most proposals wins.
update public.profiles p
set dsa_enabled = true,
    dsa_goal_id = (
      select g.id
      from dsa.proposals d
      join public.goals g on g.id::text = d.goal and g.user_id = p.id
      where d.student = p.id::text
      group by g.id
      order by count(*) desc, g.id
      limit 1
    )
where exists (select 1 from dsa.proposals d where d.student = p.id::text)
   or exists (select 1 from dsa.attempts a where a.student = p.id::text);
