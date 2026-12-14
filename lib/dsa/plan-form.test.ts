import { describe, expect, it } from "vitest";
import { accessibleEntries, addDays, DAILY_MINUTES, daysInclusive, defaultDeadline, DURATIONS, leftOutMessage, LIST_CHOICES, LIST_NAMES, LIST_REASONS } from "./plan-form";

describe("plan card dates", () => {
  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-12-13", 0)).toBe("2026-12-13");
  });

  it("counts both the start and end day", () => {
    expect(daysInclusive("2026-12-13", "2026-12-13")).toBe(1);
    expect(daysInclusive("2026-12-13", addDays("2026-12-13", 13))).toBe(14);
  });

  it("defaults to four weeks when the goal has no deadline", () => {
    expect(defaultDeadline("2026-12-13", null)).toBe("2027-01-09");
    expect(daysInclusive("2026-12-13", defaultDeadline("2026-12-13", null))).toBe(28);
  });

  it("never defaults to a one-day plan", () => {
    expect(defaultDeadline("2026-12-13", "2026-12-13")).toBe("2027-01-09");
    expect(defaultDeadline("2026-12-13", "2026-11-01")).toBe("2027-01-09");
  });

  it("uses the goal's own deadline when it is ahead and within a year", () => {
    expect(defaultDeadline("2026-12-13", "2027-03-01")).toBe("2027-03-01");
    expect(defaultDeadline("2026-12-13", "2028-06-01")).toBe("2027-01-09");
  });

  it("offers quick lengths the scheduler accepts", () => {
    for (const [, days] of DURATIONS) expect(days).toBeLessThanOrEqual(366);
    for (const minutes of DAILY_MINUTES) expect(minutes).toBeGreaterThan(0);
  });
});

describe("plan card lists", () => {
  it("starts with the automatic pick and names every list", () => {
    expect(LIST_CHOICES[0][0]).toBe("auto");
    for (const id of Object.keys(LIST_NAMES)) {
      expect(LIST_CHOICES.some(([choice]) => choice === id)).toBe(true);
      expect(LIST_REASONS[id as keyof typeof LIST_REASONS]).toBeTruthy();
    }
  });
});

describe("accessibleEntries", () => {
  const entries = [
    { entry_id: "a", title: "Free", group: "Arrays", problem_id: "p1", paid_only: false },
    { entry_id: "b", title: "Premium", group: "Arrays", problem_id: "p2", paid_only: true },
    { entry_id: "c", title: "Unknown", group: "Sorting", problem_id: "p3", paid_only: null },
    { entry_id: "d", title: "Premium again", group: "DP", problem_id: "p2", paid_only: true },
  ];

  it("leaves out premium and unconfirmed problems unless approved", () => {
    expect(accessibleEntries(entries, { paid: false, unknown: false })).toEqual({ kept: ["a"], leftOutPaid: 1, leftOutUnknown: 1 });
  });

  it("keeps them once the student approves", () => {
    expect(accessibleEntries(entries, { paid: true, unknown: true }).kept).toEqual(["a", "b", "c", "d"]);
    expect(accessibleEntries(entries, { paid: true, unknown: false })).toEqual({ kept: ["a", "b", "d"], leftOutPaid: 0, leftOutUnknown: 1 });
  });

  it("explains what was left out in plain words", () => {
    expect(leftOutMessage(0, 0)).toBe("");
    expect(leftOutMessage(97, 0)).toContain("97 LeetCode Premium problems were left out");
    expect(leftOutMessage(1, 2)).toContain("1 LeetCode Premium problem was left out");
    expect(leftOutMessage(1, 2)).toContain("2 problems were left out because we couldn't confirm they are free");
  });
});
