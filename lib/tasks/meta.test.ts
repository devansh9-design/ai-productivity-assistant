import { describe, expect, it } from "vitest";
import { taskMeta } from "./meta";

const base = { routine_id: null, estimated_minutes: null, due_date: null, status: "todo" as const };

describe("taskMeta", () => {
  it("is empty when nothing is worth showing", () => {
    expect(taskMeta(base, "2026-12-14")).toBe("");
    expect(taskMeta({ ...base, due_date: "2026-12-14" }, "2026-12-14")).toBe("");
  });

  it("shows routine, minutes and an overdue date", () => {
    expect(taskMeta({ ...base, routine_id: "r1", estimated_minutes: 60, due_date: "2026-12-10" }, "2026-12-14"))
      .toBe("Routine · 60 min · Due 2026-12-10");
  });

  it("drops the overdue date once done, and names skipped and deferred work", () => {
    expect(taskMeta({ ...base, due_date: "2026-12-10", status: "completed" }, "2026-12-14")).toBe("");
    expect(taskMeta({ ...base, status: "skipped" }, "2026-12-14")).toBe("Skipped");
    expect(taskMeta({ ...base, status: "deferred" }, "2026-12-14")).toBe("Not today");
  });
});
