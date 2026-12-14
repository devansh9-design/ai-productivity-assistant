import { describe, expect, it } from "vitest";
import { focusMinutesByTask } from "@/lib/tasks/focus";

const session = (task_id: string, minutes: number | null, ended = true) => ({
  id: `${task_id}-${minutes}-${ended}`, task_id, started_at: "2026-12-14T09:00:00Z", ended_at: ended ? "2026-12-14T10:00:00Z" : null, minutes,
});

describe("focusMinutesByTask", () => {
  it("adds up a task's valid finished sessions", () => {
    const result = focusMinutesByTask([{ id: "a", actual_minutes: null }], [session("a", 20), session("a", 25), session("a", null), session("a", 5, false)]);
    expect(result.get("a")).toBe(45);
  });

  it("falls back to entered actual minutes only when there are no timer sessions", () => {
    const result = focusMinutesByTask([{ id: "a", actual_minutes: 30 }, { id: "b", actual_minutes: 30 }], [session("b", 10)]);
    expect(result.get("a")).toBe(30);
    expect(result.get("b")).toBe(10);
  });

  it("is zero for a task with no time at all", () => {
    expect(focusMinutesByTask([{ id: "a", actual_minutes: null }], []).get("a")).toBe(0);
  });
});
