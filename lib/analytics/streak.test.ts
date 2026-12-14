import { describe, expect, it } from "vitest";
import { currentStreak } from "@/lib/analytics/metrics";

const done = (iso: string) => ({ status: "completed", completed_at: iso });

describe("currentStreak", () => {
  const tz = "UTC";

  it("counts back through consecutive days with a completed task", () => {
    const tasks = [done("2026-12-12T10:00:00Z"), done("2026-12-13T10:00:00Z"), done("2026-12-14T09:00:00Z")];
    expect(currentStreak(tasks, "2026-12-14", tz)).toBe(3);
  });

  it("keeps yesterday's streak alive until something is done today", () => {
    const tasks = [done("2026-12-12T10:00:00Z"), done("2026-12-13T10:00:00Z")];
    expect(currentStreak(tasks, "2026-12-14", tz)).toBe(2);
  });

  it("is broken by a day with nothing done, and ignores open tasks", () => {
    const tasks = [done("2026-12-11T10:00:00Z"), done("2026-12-13T10:00:00Z"), { status: "todo", completed_at: null }];
    expect(currentStreak(tasks, "2026-12-14", tz)).toBe(1);
    expect(currentStreak([], "2026-12-14", tz)).toBe(0);
  });
});
