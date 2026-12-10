import { describe, expect, it } from "vitest";
import { eligibleDSATask, sessionTasks } from "@/lib/dsa/tasks";

const USER = "11111111-1111-4111-8111-111111111111";
const GOAL = "22222222-2222-4222-8222-222222222222";
const OTHER_GOAL = "33333333-3333-4333-8333-333333333333";
const DATE = "2026-12-10";

function session(overrides: Record<string, unknown> = {}) {
  return {
    session_id: "44444444-4444-4444-8444-444444444444",
    goal_id: GOAL,
    problem_id: "leetcode:1",
    title: "Two Sum",
    date: DATE,
    kind: "practice",
    estimated_minutes: 30,
    ...overrides,
  };
}

describe("sessionTasks", () => {
  it("turns a confirmed session into a DSA task with the session's stable id", () => {
    const [task] = sessionTasks([session()], USER, DATE, new Set([GOAL]));
    expect(task).toMatchObject({
      id: "44444444-4444-4444-8444-444444444444",
      user_id: USER,
      goal_id: GOAL,
      title: "DSA practice: Two Sum",
      category: "dsa",
      status: "todo",
      due_date: DATE,
      occurrence_date: DATE,
      estimated_minutes: 30,
    });
    expect(task.description).toContain("does not count as a solved problem");
  });

  it("skips sessions for another day, a goal the student does not own, or a repeated id", () => {
    const rows = sessionTasks(
      [
        session({ date: "2026-12-11" }),
        session({ session_id: "55555555-5555-4555-8555-555555555555", goal_id: OTHER_GOAL }),
        session(),
        session(),
      ],
      USER, DATE, new Set([GOAL]),
    );
    expect(rows.map((row) => row.id)).toEqual(["44444444-4444-4444-8444-444444444444"]);
  });

  it("rejects malformed service output instead of writing it", () => {
    for (const bad of [
      { session_id: "not-a-uuid" },
      { kind: "lecture" },
      { estimated_minutes: 0 },
      { estimated_minutes: 12.5 },
      { title: "   " },
      { date: "2026-02-30" },
      { problem_id: "x".repeat(251) },
    ]) {
      expect(() => sessionTasks([session(bad)], USER, DATE, new Set([GOAL]))).toThrow();
    }
    expect(() => sessionTasks("nope", USER, DATE, new Set([GOAL]))).toThrow("Invalid DSA session list.");
    expect(() => sessionTasks([], "not-a-user", DATE, new Set([GOAL]))).toThrow("Invalid task owner or date.");
  });

  it("caps long titles to the task title limit", () => {
    const [task] = sessionTasks([session({ title: "x".repeat(400) })], USER, DATE, new Set([GOAL]));
    expect(task.title).toHaveLength(200);
  });
});

describe("eligibleDSATask", () => {
  it("plans DSA tasks only on their own day and leaves other tasks alone", () => {
    expect(eligibleDSATask({ category: "dsa", occurrence_date: DATE }, DATE)).toBe(true);
    expect(eligibleDSATask({ category: "dsa", occurrence_date: "2026-12-09" }, DATE)).toBe(false);
    expect(eligibleDSATask({ category: "skill", occurrence_date: null }, DATE)).toBe(true);
    expect(eligibleDSATask({ category: null, occurrence_date: null }, DATE)).toBe(true);
  });
});
