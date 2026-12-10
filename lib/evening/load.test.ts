import { describe, expect, it } from "vitest";
import { loadEveningLog } from "@/lib/evening/load";
import { fakeSupabase } from "@/lib/testing/fake-supabase";

const DATE = "2026-12-10";

function task(id: string, title: string, extra: Record<string, unknown> = {}) {
  return { id, title, status: "todo", routine_id: null, occurrence_date: null, due_date: DATE, completed_at: null, ...extra };
}

describe("loadEveningLog", () => {
  it("sends every read in one round", async () => {
    const { supabase, queries, release } = fakeSupabase({});
    const loading = loadEveningLog(supabase, DATE, "UTC");
    await Promise.resolve();
    expect(queries.map((query) => query.split(":")[0]).sort()).toEqual([
      "checkins", "daily_plans", "evening_log_items", "goal_metrics", "goals", "journal_entries", "progress_logs", "routines", "tasks",
    ]);
    release();
    await loading;
    expect(queries).toHaveLength(9);
  });

  it("uses the plan's embedded task blocks, earliest first", async () => {
    const { supabase, release } = fakeSupabase({
      tasks: [task("t1", "Essay"), task("t2", "Reading")],
      daily_plans: [{ id: "p1", status: "confirmed", version: 2, plan_blocks: [
        { task_id: "t2", start_time: "09:00:00", end_time: "10:00:00", kind: "task" },
        { task_id: null, start_time: "08:00:00", end_time: "08:30:00", kind: "buffer" },
        { task_id: "t1", start_time: "14:00:00", end_time: "15:00:00", kind: "task" },
        { task_id: "t1", start_time: "11:00:00", end_time: "12:00:00", kind: "task" },
      ] }],
    });
    release();
    const log = await loadEveningLog(supabase, DATE, "UTC");
    expect(log.tasks.map((item) => [item.title, item.plannedTime])).toEqual([["Reading", "09:00-10:00"], ["Essay", "11:00-12:00"]]);
  });

  it("keeps only the active goals' metrics and their readings", async () => {
    const { supabase, release } = fakeSupabase({
      goals: [{ id: "g1", title: "DSA" }],
      goal_metrics: [
        { id: "m1", goal_id: "g1", name: "Problems", unit: "problems", position: 1 },
        { id: "m2", goal_id: "archived", name: "Pages", unit: "pages", position: 1 },
      ],
      progress_logs: [{ goal_metric_id: "m1", value: 3 }, { goal_metric_id: "m2", value: 40 }],
    });
    release();
    const log = await loadEveningLog(supabase, DATE, "UTC");
    expect(log.metrics).toEqual([{ id: "m1", name: "Problems", unit: "problems", goalTitle: "DSA", value: 3 }]);
    expect(log.saved).toBe(true);
  });

  it("is not saved when the only reading belongs to an inactive goal", async () => {
    const { supabase, release } = fakeSupabase({
      goal_metrics: [{ id: "m2", goal_id: "archived", name: "Pages", unit: null, position: 1 }],
      progress_logs: [{ goal_metric_id: "m2", value: 40 }],
    });
    release();
    const log = await loadEveningLog(supabase, DATE, "UTC");
    expect(log.metrics).toEqual([]);
    expect(log.saved).toBe(false);
  });

  it("links routine tasks to their routine's metric", async () => {
    const { supabase, release } = fakeSupabase({
      tasks: [task("t1", "Practice", { routine_id: "r1", occurrence_date: DATE, due_date: null })],
      routines: [{ id: "r1", goal_metric_id: "m1", metric_amount: "2" }, { id: "r2", goal_metric_id: "m1", metric_amount: "5" }],
    });
    release();
    const log = await loadEveningLog(supabase, DATE, "UTC");
    expect(log.routineSources).toEqual([{ taskId: "t1", title: "Practice", goalMetricId: "m1", amount: 2 }]);
  });
});
