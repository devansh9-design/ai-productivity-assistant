import { describe, expect, it } from "vitest";
import { loadDayFacts } from "@/lib/feedback/load";
import { fakeSupabase } from "@/lib/testing/fake-supabase";

// A Thursday, so the week runs from Monday 7 December.
const DATE = "2026-12-10";

describe("loadDayFacts", () => {
  it("sends every read in one round", async () => {
    const { supabase, queries, release } = fakeSupabase({});
    const loading = loadDayFacts(supabase, DATE);
    await Promise.resolve();
    expect(queries).toHaveLength(9);
    expect(queries).toContain("evening_log_items:task_id,outcome,reason,tasks(title)");
    release();
    await loading;
    expect(queries).toHaveLength(9);
  });

  it("titles log items from the embedded task", async () => {
    const { supabase, release } = fakeSupabase({
      evening_log_items: [
        { task_id: "t1", outcome: "done", reason: null, tasks: { title: "Essay" } },
        { task_id: "t2", outcome: "skipped", reason: "Ran out of time", tasks: [{ title: "Reading" }] },
        { task_id: "t3", outcome: "done", reason: null, tasks: null },
      ],
    });
    release();
    const facts = await loadDayFacts(supabase, DATE);
    expect(facts.items.done).toEqual(["Essay", "Task"]);
    expect(facts.items.skipped).toEqual([{ title: "Reading", reason: "Ran out of time" }]);
  });

  it("counts only the active goals' metrics toward their targets", async () => {
    const { supabase, release } = fakeSupabase({
      goals: [{ id: "g1", title: "DSA" }],
      weekly_targets: [{ goal_id: "g1", title: "Solve 10", goal_metric_id: "m1", target_value: 10 }],
      goal_metrics: [
        { id: "m1", goal_id: "g1", name: "Problems", unit: "problems", aggregation: "sum" },
        { id: "m2", goal_id: "archived", name: "Pages", unit: "pages", aggregation: "sum" },
      ],
      progress_logs: [
        { goal_metric_id: "m1", value: 3 },
        { goal_metric_id: "m1", value: 4 },
        { goal_metric_id: "m2", value: 50 },
      ],
    });
    release();
    const facts = await loadDayFacts(supabase, DATE);
    expect(facts.goals).toHaveLength(1);
    expect(facts.goals[0].targets[0]).toMatchObject({ metricId: "m1", logged: 7, target: 10 });
  });
});
