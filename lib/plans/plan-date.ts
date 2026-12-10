import { addDaysToISODate, getLocalTimeHHMM, getTodayISODate } from "@/lib/tasks/timezone";

/**
 * Which day a plan is generated for. Today is the default; tomorrow lets a
 * student plan the next day the evening before (issue #16). Replanning, AI
 * proposals and the AI context always work on today.
 */
export const PLAN_DAYS = ["today", "tomorrow"] as const;
export type PlanDay = (typeof PLAN_DAYS)[number];

/** The form field and query parameter that carry the chosen plan day. */
export const PLAN_DAY_FIELD = "plan_day";

/** Anything other than "tomorrow" (missing, empty, unknown) means today. */
export function parsePlanDay(value: unknown): PlanDay {
  return value === "tomorrow" ? "tomorrow" : "today";
}

export interface PlanDateContext {
  day: PlanDay;
  /** The date being planned, YYYY-MM-DD in the student's timezone. */
  planDate: string;
  /** The student's today, YYYY-MM-DD in their timezone. */
  todayISODate: string;
  /** Day of week of planDate, 0 = Sunday, matching availability_rules.weekday. */
  weekday: number;
  /**
   * The earliest time new work may start, HH:mm. Only today has one: time that
   * has already passed today can't be planned, but all of tomorrow is ahead.
   */
  earliestStartTime: string | null;
}

/** Day of week (0 = Sunday) of a YYYY-MM-DD date, independent of any timezone. */
export function weekdayOfISODate(isoDate: string): number {
  return new Date(`${isoDate}T00:00:00Z`).getUTCDay();
}

/**
 * Works out the date to plan from the chosen day, the student's timezone and
 * the current instant. Tomorrow is the calendar day after the student's local
 * today, so late in the evening (when UTC has already moved on) it is still
 * the next local day, and a DST change never skips or repeats a day.
 */
export function resolvePlanDate(day: PlanDay, timeZone: string, now: Date = new Date()): PlanDateContext {
  const todayISODate = getTodayISODate(timeZone, now);
  const planDate = day === "tomorrow" ? addDaysToISODate(todayISODate, 1) : todayISODate;
  return {
    day,
    planDate,
    todayISODate,
    weekday: weekdayOfISODate(planDate),
    earliestStartTime: day === "today" ? getLocalTimeHHMM(timeZone, now) : null,
  };
}
