import { describe, expect, it } from "vitest";
import { DEFAULT_REMINDER_SETTINGS, localDate, parseReminderSettings, planReminders, type ReminderSettings } from "./reminders";

const ON: ReminderSettings = { enabled: true, morning: "08:00", evening: "20:00" };
// Local time, so the tests hold in any time zone.
const now = new Date(2026, 11, 14, 12, 0);
const today = (done: number, total: number) => ({ date: localDate(now), done, total });

describe("planReminders", () => {
  it("schedules nothing when reminders are off", () => {
    expect(planReminders({ ...ON, enabled: false }, now, null)).toEqual([]);
  });

  it("skips times already past today and covers the week ahead", () => {
    const plan = planReminders(ON, now, today(1, 3));
    // Today's morning has passed: today's evening, then 6 more days of both.
    expect(plan).toHaveLength(1 + 6 * 2);
    expect(plan[0].at).toEqual(new Date(2026, 11, 14, 20, 0));
    expect(plan[1].at).toEqual(new Date(2026, 11, 15, 8, 0));
    expect(plan.at(-1)!.at).toEqual(new Date(2026, 11, 20, 20, 0));
  });

  it("says how many tasks are left this evening", () => {
    const [evening] = planReminders(ON, now, today(1, 3));
    expect(evening.title).toBe("2 tasks left today");
    expect(evening.body).toBe("You've done 1 of 3. There's still time to finish.");
    expect(planReminders(ON, now, today(2, 3))[0].title).toBe("1 task left today");
  });

  it("drops this evening's reminder once everything is done", () => {
    const plan = planReminders(ON, now, today(3, 3));
    expect(plan[0].at).toEqual(new Date(2026, 11, 15, 8, 0));
    expect(plan).toHaveLength(6 * 2);
  });

  it("uses a general nudge for later days and for a stale or empty snapshot", () => {
    const stale = { date: "2026-12-13", done: 3, total: 3 };
    expect(planReminders(ON, now, stale)[0].title).toBe("How did today go?");
    expect(planReminders(ON, now, today(0, 0))[0].title).toBe("How did today go?");
    expect(planReminders(ON, now, today(1, 3)).filter((r) => r.title === "How did today go?")).toHaveLength(6);
  });

  it("leaves out a reminder whose time is off, and keeps ids stable", () => {
    const plan = planReminders({ ...ON, morning: null }, new Date(2026, 11, 14, 6, 0), null);
    expect(plan.every((r) => r.at.getHours() === 20)).toBe(true);
    expect(plan.map((r) => r.id)).toEqual([1001, 1003, 1005, 1007, 1009, 1011, 1013]);
    expect(plan.every((r) => r.url === "/today")).toBe(true);
  });
});

describe("parseReminderSettings", () => {
  it("falls back to the defaults for missing or malformed values", () => {
    expect(parseReminderSettings(null)).toEqual(DEFAULT_REMINDER_SETTINGS);
    expect(parseReminderSettings("not json")).toEqual(DEFAULT_REMINDER_SETTINGS);
    expect(parseReminderSettings('{"enabled":true,"morning":"25:00","evening":null}')).toEqual({ enabled: true, morning: "08:00", evening: null });
    expect(parseReminderSettings('{"enabled":"yes","morning":"07:30"}')).toEqual({ enabled: false, morning: "07:30", evening: "20:00" });
  });
});
