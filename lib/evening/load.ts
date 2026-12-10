import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { selectLogTasks, type LogOutcome, type RoutineMetricSource } from "@/lib/evening/log";
import { getCompletedToday } from "@/lib/tasks/filters";
import type { Checkin, DailyPlan, Goal, GoalMetric, JournalEntry, PlanBlock, Routine, Task } from "@/lib/types";

export interface EveningLogTask {
  id: string;
  title: string;
  status: Task["status"];
  isRoutine: boolean;
  /** "13:00-14:00" when it is on today's plan. */
  plannedTime: string | null;
  outcome: LogOutcome | null;
  reason: string | null;
}

export interface EveningLogMetric {
  id: string;
  name: string;
  unit: string | null;
  goalTitle: string;
  /** Today's saved reading, if any. */
  value: number | null;
}

export interface EveningLogData {
  date: string;
  tasks: EveningLogTask[];
  metrics: EveningLogMetric[];
  routineSources: RoutineMetricSource[];
  evening: { mood: number | null; lesson: string | null; note: string | null };
  /** True once anything has been saved for the day. */
  saved: boolean;
}

/**
 * Everything the evening log for one day shows, through the student's own RLS-scoped client.
 * Every read goes out in one round: plan blocks come embedded in the plan, and metrics,
 * routines and today's readings are read for the whole account (RLS keeps them to this
 * student) and narrowed here, so nothing waits on an earlier answer.
 */
export async function loadEveningLog(supabase: SupabaseClient, date: string, timeZone: string): Promise<EveningLogData> {
  const [tasksResult, plansResult, itemsResult, goalsResult, checkinResult, journalResult, metricsResult, routinesResult, logsResult] = await Promise.all([
    supabase.from("tasks").select("*").returns<Task[]>(),
    supabase.from("daily_plans").select("id,status,version,plan_blocks(task_id,start_time,end_time,kind)").eq("plan_date", date)
      .in("status", ["draft", "publishing", "publication_failed", "confirmed"])
      .order("version", { ascending: false }).limit(1)
      .returns<Array<Pick<DailyPlan, "id" | "status" | "version"> & { plan_blocks: Array<Pick<PlanBlock, "task_id" | "start_time" | "end_time" | "kind">> | null }>>(),
    supabase.from("evening_log_items").select("task_id,outcome,reason").eq("log_date", date)
      .returns<Array<{ task_id: string; outcome: LogOutcome; reason: string | null }>>(),
    supabase.from("goals").select("id,title").eq("status", "active").returns<Array<Pick<Goal, "id" | "title">>>(),
    supabase.from("checkins").select("*").eq("checkin_date", date).eq("type", "evening").maybeSingle<Checkin>(),
    supabase.from("journal_entries").select("*").eq("entry_date", date).maybeSingle<JournalEntry>(),
    supabase.from("goal_metrics").select("*").order("position").returns<GoalMetric[]>(),
    supabase.from("routines").select("id,goal_metric_id,metric_amount").returns<Array<Pick<Routine, "id" | "goal_metric_id" | "metric_amount">>>(),
    supabase.from("progress_logs").select("goal_metric_id,value").eq("log_date", date).returns<Array<{ goal_metric_id: string; value: number }>>(),
  ]);
  const firstError = tasksResult.error ?? plansResult.error ?? itemsResult.error ?? goalsResult.error ?? checkinResult.error ?? journalResult.error
    ?? metricsResult.error ?? routinesResult.error ?? logsResult.error;
  if (firstError) throw new Error(firstError.message);

  const blocks = [...(plansResult.data?.[0]?.plan_blocks ?? [])]
    .filter((block) => block.kind === "task")
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  const plannedStart = new Map<string, string>();
  const plannedTime = new Map<string, string>();
  for (const block of blocks) {
    if (!block.task_id || plannedStart.has(block.task_id)) continue;
    plannedStart.set(block.task_id, block.start_time);
    plannedTime.set(block.task_id, `${block.start_time.slice(0, 5)}-${block.end_time.slice(0, 5)}`);
  }

  const allTasks = tasksResult.data ?? [];
  const items = new Map((itemsResult.data ?? []).map((item) => [item.task_id, item]));
  const tasks = selectLogTasks(allTasks, {
    date,
    completedTodayIds: new Set(getCompletedToday(allTasks, date, timeZone).map((task) => task.id)),
    plannedStart,
    loggedIds: new Set(items.keys()),
  });

  const goals = goalsResult.data ?? [];
  const goalTitle = new Map(goals.map((goal) => [goal.id, goal.title]));
  // Only the active goals' metrics are shown, and only their readings count.
  const metrics = (metricsResult.data ?? []).filter((metric) => goalTitle.has(metric.goal_id));
  const metricIds = new Set(metrics.map((metric) => metric.id));
  const todayValue = new Map((logsResult.data ?? []).filter((log) => metricIds.has(log.goal_metric_id)).map((log) => [log.goal_metric_id, Number(log.value)]));

  const routineMetric = new Map((routinesResult.data ?? []).map((routine) => [routine.id, routine]));
  const routineSources: RoutineMetricSource[] = [];
  for (const task of tasks) {
    const routine = task.routine_id ? routineMetric.get(task.routine_id) : undefined;
    if (routine?.goal_metric_id && routine.metric_amount) {
      routineSources.push({ taskId: task.id, title: task.title, goalMetricId: routine.goal_metric_id, amount: Number(routine.metric_amount) });
    }
  }

  return {
    date,
    tasks: tasks.map((task) => {
      const item = items.get(task.id);
      return {
        id: task.id,
        title: task.title,
        status: task.status,
        isRoutine: task.routine_id !== null,
        plannedTime: plannedTime.get(task.id) ?? null,
        // Already completed today counts as done until the student says otherwise.
        outcome: item?.outcome ?? (task.status === "completed" ? "done" : null),
        reason: item?.reason ?? null,
      };
    }),
    metrics: metrics.map((metric) => ({
      id: metric.id,
      name: metric.name,
      unit: metric.unit,
      goalTitle: goalTitle.get(metric.goal_id) ?? "Goal",
      value: todayValue.get(metric.id) ?? null,
    })),
    routineSources,
    evening: {
      mood: checkinResult.data?.mood ?? null,
      lesson: checkinResult.data?.lesson ?? null,
      note: journalResult.data?.reflection ?? null,
    },
    saved: items.size > 0 || checkinResult.data !== null || journalResult.data !== null || todayValue.size > 0,
  };
}
