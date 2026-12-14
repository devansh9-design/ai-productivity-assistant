import Link from "next/link";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { TaskCheckbox, TaskMenu } from "@/components/task-action-form";
import { taskMeta } from "@/lib/tasks/meta";
import { TaskTimer } from "@/components/task-timer";
import { TaskRowStatus } from "@/components/task-row-status";
import { EveningLogForm } from "@/components/evening-log-form";
import { NewTaskForm } from "@/components/new-task-form";
import { TodayCalendar } from "@/components/today-calendar";
import { MonthCalendar, monthLabel } from "@/components/month-calendar";
import { loadMonth } from "@/lib/month/load";
import { monthOf, type MonthCell } from "@/lib/month/view";
import { DailyFeedbackCard, type FeedbackCardData } from "@/components/daily-feedback-card";
import { loadDayFacts, loadFeedbackState } from "@/lib/feedback/load";
import { dayLine, describeCandidate, sessionsLine, targetLine } from "@/lib/feedback/daily";
import { loadEveningLog, type EveningLogData } from "@/lib/evening/load";
import { MorningCheckinForm } from "@/components/morning-checkin-form";
import { ActionForm } from "@/components/action-form";
import { ActionSubmitButton } from "@/components/action-submit-button";
import { TIMEZONE_COOKIE_NAME } from "@/lib/tasks/timezone";
import { getCompletedToday, getTodayTasks, getTopPriorities } from "@/lib/tasks/filters";
import { LevelUp } from "@/components/level-up";
import { currentStreak } from "@/lib/analytics/metrics";
import { SetScore, TasksLabel, ThemeQuest, type LiveTask } from "@/components/theme-quest";
import { focusMinutesByTask } from "@/lib/tasks/focus";
import { ReminderSync } from "@/components/native-reminders";
import { DEFAULT_TIMEZONE } from "@/lib/tasks/timezone";
import { generateDraftPlan } from "@/lib/plans/actions";
import { parsePlanDay, PLAN_DAY_FIELD, resolvePlanDate } from "@/lib/plans/plan-date";
import { PlanTimeline } from "@/components/plan-timeline";
import { ReplanPanel } from "@/components/replan-panel";
import { loadPersonalization } from "@/lib/preferences/load";
import { loadWeeklyPlan, type SavedWeeklyPlan } from "@/lib/review/load";
import { mondayOf } from "@/lib/review/week";
import { WeekPrioritiesCard } from "@/components/review/week-priorities-card";
import type { Checkin, DailyPlan, FixedCommitment, PlanBlock, PlanUnscheduledTask, Task, TaskSession } from "@/lib/types";
import { errorFields, log } from "@/lib/log";
import { materializeRoutineTasks } from "@/lib/routines/materialize";

function TaskRow({ task, activeSession, today, focusMinutes }: { task: Task; activeSession: TaskSession | null; today: string; focusMinutes: number }) {
  const done = task.status === "completed";
  const meta = taskMeta(task, today);
  return (
    // The tick box, timer and menu share a just-saved status, so all update when a save returns.
    <TaskRowStatus pageStatus={task.status}>
      <li className="flex items-center gap-3 py-3">
        <TaskCheckbox task={task} />
        <div className="min-w-0 flex-1">
          <p className={`font-medium ${done ? "text-slate-400 line-through" : "text-slate-900"}`}>{task.title}</p>
          {meta && <p className="text-xs text-slate-500">{meta}</p>}
        </div>
        <SetScore done={done} minutes={focusMinutes} estimate={task.estimated_minutes} startedAt={activeSession?.started_at ?? null} />
        {!done && <TaskTimer taskId={task.id} activeSession={activeSession} />}
        <TaskMenu task={task} />
      </li>
    </TaskRowStatus>
  );
}

const ACTIVE_PLAN_STATUSES = ["draft", "publishing", "publication_failed", "confirmed"];

async function loadFeedbackCard(supabase: SupabaseClient, todayISODate: string): Promise<FeedbackCardData> {
  const [facts, state] = await Promise.all([loadDayFacts(supabase, todayISODate), loadFeedbackState(supabase, todayISODate)]);
  const today = dayLine(facts);
  return {
    source: state.feedback?.source ?? null,
    summary: state.feedback?.summary ?? null,
    numbers: [
      ...(today ? [{ heading: null, lines: [today] }] : []),
      ...facts.goals.map((goal) => ({
        heading: goal.title,
        lines: [...goal.targets.map(targetLine), ...(goal.sessions ? [sessionsLine(goal.sessions)] : [])],
      })),
    ],
    suggestions: (state.feedback?.suggestions ?? []).map((item) => ({
      id: item.id, description: describeCandidate(item, facts.tomorrow), reason: item.reason, status: item.status,
    })),
    needsFeedback: state.needsFeedback,
  };
}

export default async function TodayPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const cookieStore = await cookies();
  const timeZone = cookieStore.get(TIMEZONE_COOKIE_NAME)?.value || DEFAULT_TIMEZONE;
  // The Daily schedule card shows today's plan, or tomorrow's with ?plan=tomorrow.
  // Everything else on the page is about today.
  const planDay = parsePlanDay((await searchParams).plan);
  const { todayISODate, planDate } = resolvePlanDate(planDay, timeZone);
  const planningTomorrow = planDay === "tomorrow";

  const supabase = await createClient();
  // Every read below goes out at once; the page waits for the slowest, not the sum.
  // Today's routine sessions become tasks first, so only reads that see tasks wait for that.
  const materialized = materializeRoutineTasks(supabase, todayISODate);
  const afterMaterialize = <T,>(load: () => PromiseLike<T>): Promise<T> => materialized.then(() => load());

  const plansPromise = Promise.resolve(
    // Today's plans, and tomorrow's too when that is the day being planned.
    supabase.from("daily_plans").select("*").in("plan_date", [...new Set([todayISODate, planDate])]).order("version", { ascending: false }).returns<DailyPlan[]>(),
  );
  // Blocks and unscheduled tasks follow as soon as the plan ids are known.
  const planDetailsPromise = plansPromise.then(async ({ data }) => {
    const planIds = (data ?? []).filter((p) => p.plan_date === planDate).map((p) => p.id);
    if (planIds.length === 0) return { blocks: [] as PlanBlock[], unscheduled: [] as PlanUnscheduledTask[] };
    const [{ data: blocks }, { data: unscheduled }] = await Promise.all([
      supabase.from("plan_blocks").select("*").in("daily_plan_id", planIds).order("start_time").returns<PlanBlock[]>(),
      supabase.from("plan_unscheduled_tasks").select("*").in("daily_plan_id", planIds).returns<PlanUnscheduledTask[]>(),
    ]);
    return { blocks: blocks ?? [], unscheduled: unscheduled ?? [] };
  });

  const [
    { data: tasks, error: tasksError },
    { data: activeSessions },
    { data: allPlans },
    { blocks: allBlocks, unscheduled: allUnscheduled },
    { data: fixedCommitments },
    { data: calendarSwitches },
    { data: morningCheckin },
    personalization,
    { data: goalOptions },
    monthWeeks,
    weekPlan,
    eveningLog,
    feedbackCard,
  ] = await Promise.all([
    afterMaterialize(() => supabase.from("tasks").select("*").order("due_date", { ascending: true }).returns<Task[]>()),
    supabase.from("task_sessions").select("*").is("ended_at", null).returns<TaskSession[]>(),
    plansPromise,
    planDetailsPromise,
    supabase.from("fixed_commitments").select("*").eq("commitment_date", planDate).order("start_time").returns<FixedCommitment[]>(),
    // Display only; the plan actions re-read the switches before any Google call.
    supabase.from("integration_status").select("planning_enabled,publishing_enabled").eq("provider", "google_calendar").maybeSingle<{ planning_enabled: boolean; publishing_enabled: boolean }>(),
    supabase.from("checkins").select("*").eq("checkin_date", todayISODate).eq("type", "morning").maybeSingle<Checkin>(),
    afterMaterialize(() => loadPersonalization(supabase, timeZone)),
    supabase.from("goals").select("id,title").eq("status", "active").order("created_at").returns<Array<{ id: string; title: string }>>(),
    // The calendar beside Today; the page still works if it can't load.
    afterMaterialize(() => loadMonth(supabase, monthOf(todayISODate), todayISODate, timeZone)).catch((error: unknown): MonthCell[][] | null => {
      log("error", "today.calendar_failed", errorFields(error));
      return null;
    }),
    afterMaterialize(() => loadWeeklyPlan(supabase, mondayOf(todayISODate))).catch((error: unknown): SavedWeeklyPlan | null => {
      log("error", "today.week_priorities_failed", errorFields(error));
      return null;
    }),
    afterMaterialize(() => loadEveningLog(supabase, todayISODate, timeZone)).catch((error: unknown): EveningLogData | null => {
      log("error", "today.evening_log_failed", errorFields(error));
      return null;
    }),
    // Numbers are worked out here from live data on every load; the stored note never carries them.
    afterMaterialize(() => loadFeedbackCard(supabase, todayISODate)).catch((error: unknown): FeedbackCardData | null => {
      log("error", "today.feedback_failed", errorFields(error));
      return null;
    }),
  ]);
  const calendarPauseNote = [
    calendarSwitches?.planning_enabled === false && "Calendar planning is paused: plans do not include your Google Calendar events.",
    calendarSwitches?.publishing_enabled === false && "Publishing is paused: confirmed plans are not added to Google Calendar.",
  ].filter(Boolean).join(" ");
  const plans = (allPlans ?? []).filter((p) => p.plan_date === planDate);
  const activePlan = plans.find((p) => ACTIVE_PLAN_STATUSES.includes(p.status)) ?? null;
  const hasTodayPlan = (allPlans ?? []).some((p) => p.plan_date === todayISODate && ACTIVE_PLAN_STATUSES.includes(p.status));
  const blocksByPlan = new Map<string, PlanBlock[]>();
  const unscheduledByPlan = new Map<string, PlanUnscheduledTask[]>();
  for (const b of allBlocks) {
    const list = blocksByPlan.get(b.daily_plan_id) ?? [];
    list.push(b);
    blocksByPlan.set(b.daily_plan_id, list);
  }
  for (const u of allUnscheduled) {
    const list = unscheduledByPlan.get(u.daily_plan_id) ?? [];
    list.push(u);
    unscheduledByPlan.set(u.daily_plan_id, list);
  }

  const allTasks = tasks ?? [];
  const todayTasks = getTodayTasks(allTasks, todayISODate);
  // Highest priority first, then the rest of today's work.
  const topPriorities = getTopPriorities(todayTasks, 3);
  const topPriorityIds = new Set(topPriorities.map((t) => t.id));
  const openTasks = [...topPriorities, ...todayTasks.filter((t) => !topPriorityIds.has(t.id))];
  const completedToday = getCompletedToday(allTasks, todayISODate, timeZone);
  const totalToday = todayTasks.length + completedToday.length;
  // Days in a row with a task done, for the anime themes' Corps rank and Rally.
  const streak = currentStreak(allTasks, todayISODate, timeZone);

  const activeSessionByTaskId = new Map((activeSessions ?? []).map((session) => [session.task_id, session]));

  // Focus time already logged on the tasks shown, for the Haikyuu!! theme's set
  // scores and live points. Without it those simply don't show.
  const shownTasks = [...openTasks, ...completedToday];
  const { data: finishedSessions, error: finishedSessionsError } = shownTasks.length
    ? await supabase.from("task_sessions").select("id,task_id,started_at,ended_at,minutes").in("task_id", shownTasks.map((task) => task.id)).not("ended_at", "is", null)
    : { data: [], error: null };
  if (finishedSessionsError) log("warn", "today.focus_sessions_failed", errorFields(finishedSessionsError));
  const focusByTask = focusMinutesByTask(shownTasks, finishedSessions ?? []);
  const liveTask = openTasks.find((task) => activeSessionByTaskId.has(task.id));
  const live: LiveTask | null = liveTask
    ? { title: liveTask.title, estimate: liveTask.estimated_minutes, minutes: focusByTask.get(liveTask.id) ?? 0, startedAt: (activeSessionByTaskId.get(liveTask.id) as TaskSession).started_at }
    : null;

  const formattedDate = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());
  // planDate is a calendar date, so it is formatted at noon UTC to show that same date.
  const planDateLabel = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }).format(new Date(`${planDate}T12:00:00Z`));
  const scheduleDescription = planningTomorrow ? planDateLabel : !activePlan && !morningCheckin ? "Answer the two questions above to get a plan." : "";
  const generateLabel = activePlan ? "Replan" : planningTomorrow ? "Plan tomorrow" : "Make my plan";

  return (
    // The heading and today's cards fill the left column; the month calendar has its own
    // column at the top right, level with the heading (below everything on a phone).
    <section aria-labelledby="page-title" className="grid gap-x-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="mx-auto w-full min-w-0 max-w-4xl">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-500">{formattedDate}</p>
          <h1 id="page-title" className="mt-1 text-3xl font-bold tracking-tight text-slate-900">Today</h1>
        </div>
        <Link href="/ai" className="btn-secondary">Ask AI</Link>
      </div>

      <MorningCheckinForm existingCheckin={morningCheckin ?? null} hasPlan={hasTodayPlan} />

      <div className="mt-6 card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-lg font-semibold text-slate-900">Plan</h2>
              <nav aria-label="Day to plan" className="inline-flex rounded-lg bg-slate-100 p-0.5 text-sm font-medium">
                {(["today", "tomorrow"] as const).map((day) => (
                  <Link
                    key={day}
                    href={day === "today" ? "/today" : "/today?plan=tomorrow"}
                    scroll={false}
                    aria-current={planDay === day ? "page" : undefined}
                    className={`rounded-md px-3 py-1 ${planDay === day ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
                  >
                    {day === "today" ? "Today" : "Tomorrow"}
                  </Link>
                ))}
              </nav>
            </div>
            {scheduleDescription && <p className="mt-1 text-sm text-slate-600">{scheduleDescription}</p>}
            {calendarPauseNote && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{calendarPauseNote} <Link href="/settings" className="font-semibold underline">Change in Settings</Link></p>}</div>
          {(planningTomorrow || morningCheckin || activePlan) && (
            <ActionForm action={generateDraftPlan} resetOnSuccess={false}>
              <input type="hidden" name={PLAN_DAY_FIELD} value={planDay} />
              <ActionSubmitButton pendingLabel="Generating..." className="btn-primary">{generateLabel}</ActionSubmitButton>
            </ActionForm>
          )}
        </div>
      </div>

      {/* The week's priorities are about today, so they stay out of tomorrow's view. */}
      {!planningTomorrow && <WeekPrioritiesCard priorities={weekPlan?.priorities ?? []} />}

      {activePlan && (
        <PlanTimeline
          plan={activePlan}
          blocks={blocksByPlan.get(activePlan.id) ?? []}
          unscheduledTasks={unscheduledByPlan.get(activePlan.id) ?? []}
          allTasks={allTasks}
          fixedCommitments={fixedCommitments ?? []}
        />
      )}

      {/* Replanning reworks the rest of today, so it is offered on today's plan only. */}
      {!planningTomorrow && activePlan && (activePlan.status === "draft" || activePlan.status === "confirmed") && (
        <ReplanPanel lowEnergyMaxBlockMinutes={personalization.preferences.lowEnergyMaxBlockMinutes} />
      )}


      <section aria-labelledby="tasks-title" className="mt-8">
        <div className="flex items-baseline justify-between">
          <h2 id="tasks-title" className="text-lg font-semibold text-slate-900"><TasksLabel /></h2>
          {totalToday > 0 && <span className="text-sm text-slate-500">{completedToday.length} of {totalToday} done</span>}
        </div>
        <LevelUp done={completedToday.length} total={totalToday} today={todayISODate} streak={streak} />
        {/* Anime themes only: today's progress in the theme's style. */}
        <ThemeQuest done={completedToday.length} total={totalToday} streak={streak} live={live} />
          <ReminderSync done={completedToday.length} total={totalToday} />
        <NewTaskForm goals={goalOptions ?? []} today={todayISODate} />
        {tasksError ? (
          <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">Could not load today&apos;s tasks. Refresh to try again.</p>
        ) : openTasks.length > 0 ? (
          <ul className="mt-3 divide-y divide-slate-100 card px-4">
            {openTasks.map((task) => <TaskRow key={task.id} task={task} today={todayISODate} activeSession={activeSessionByTaskId.get(task.id) ?? null} focusMinutes={focusByTask.get(task.id) ?? 0} />)}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-slate-500">{completedToday.length ? "All done for today." : "Nothing due today."}</p>
        )}
        {completedToday.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-medium text-slate-600">Done ({completedToday.length})</summary>
            <ul className="mt-2 divide-y divide-slate-100 card px-4">
              {completedToday.map((task) => <TaskRow key={task.id} task={task} today={todayISODate} activeSession={null} focusMinutes={focusByTask.get(task.id) ?? 0} />)}
            </ul>
          </details>
        )}
      </section>

      {eveningLog ? (
        <EveningLogForm data={eveningLog} />
      ) : (
        <p role="alert" className="mt-8 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">
          The evening log could not be loaded. Refresh the page to try again.
        </p>
      )}
      {feedbackCard && <DailyFeedbackCard data={feedbackCard} />}
      </div>

      <aside aria-label="Month calendar" className="mt-8 self-start lg:sticky lg:top-6 lg:mt-0">
        {monthWeeks ? (
          <TodayCalendar
            title={monthLabel(monthOf(todayISODate))}
            compact={<MonthCalendar month={monthOf(todayISODate)} weeks={monthWeeks} compact />}
            full={<MonthCalendar month={monthOf(todayISODate)} weeks={monthWeeks} />}
          />
        ) : (
          <p role="alert" className="rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">The calendar could not be loaded. Refresh to try again.</p>
        )}
      </aside>
    </section>
  );
}
