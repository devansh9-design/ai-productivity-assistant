import { describe, expect, it } from "vitest";
import { parsePlanDay, resolvePlanDate, weekdayOfISODate } from "./plan-date";

describe("parsePlanDay", () => {
  it("reads tomorrow and treats anything else as today", () => {
    expect(parsePlanDay("tomorrow")).toBe("tomorrow");
    expect(parsePlanDay("today")).toBe("today");
    expect(parsePlanDay(null)).toBe("today");
    expect(parsePlanDay(undefined)).toBe("today");
    expect(parsePlanDay("")).toBe("today");
    expect(parsePlanDay("Tomorrow")).toBe("today");
    expect(parsePlanDay("yesterday")).toBe("today");
  });
});

describe("weekdayOfISODate", () => {
  it("gives Sunday as 0 regardless of the server's timezone", () => {
    expect(weekdayOfISODate("2026-12-13")).toBe(0);
    expect(weekdayOfISODate("2026-12-14")).toBe(1);
    expect(weekdayOfISODate("2026-12-19")).toBe(6);
  });
});

describe("resolvePlanDate", () => {
  it("plans today from the current local time", () => {
    const now = new Date("2026-12-10T15:30:00Z");
    expect(resolvePlanDate("today", "UTC", now)).toEqual({
      day: "today", planDate: "2026-12-10", todayISODate: "2026-12-10", weekday: 4, earliestStartTime: "15:30",
    });
  });

  it("plans tomorrow with no earliest start time", () => {
    const now = new Date("2026-12-10T15:30:00Z");
    expect(resolvePlanDate("tomorrow", "UTC", now)).toEqual({
      day: "tomorrow", planDate: "2026-12-11", todayISODate: "2026-12-10", weekday: 5, earliestStartTime: null,
    });
  });

  it("late in the evening west of UTC, tomorrow is the next local day, not two days ahead", () => {
    // 23:30 on 10 Dec in Los Angeles is already 11 Dec in UTC.
    const now = new Date("2026-12-11T07:30:00Z");
    const plan = resolvePlanDate("tomorrow", "America/Los_Angeles", now);
    expect(plan.todayISODate).toBe("2026-12-10");
    expect(plan.planDate).toBe("2026-12-11");
    expect(plan.weekday).toBe(5);
    expect(resolvePlanDate("today", "America/Los_Angeles", now).earliestStartTime).toBe("23:30");
  });

  it("just before local midnight east of UTC, tomorrow follows the local day", () => {
    // 23:59 on 10 Dec in Kolkata (UTC+5:30) is still 10 Dec in UTC.
    const now = new Date("2026-12-10T18:29:00Z");
    expect(resolvePlanDate("tomorrow", "Asia/Kolkata", now).planDate).toBe("2026-12-11");
    // One minute later it is 11 Dec locally, so tomorrow becomes 12 Dec.
    const afterMidnight = new Date("2026-12-10T18:30:00Z");
    const plan = resolvePlanDate("tomorrow", "Asia/Kolkata", afterMidnight);
    expect(plan.todayISODate).toBe("2026-12-11");
    expect(plan.planDate).toBe("2026-12-12");
  });

  it("a timezone ahead of UTC across midnight UTC", () => {
    // 08:30 on 11 Dec in Tokyo, 23:30 on 10 Dec in UTC.
    const now = new Date("2026-12-10T23:30:00Z");
    expect(resolvePlanDate("tomorrow", "Asia/Tokyo", now).planDate).toBe("2026-12-12");
    expect(resolvePlanDate("tomorrow", "UTC", now).planDate).toBe("2026-12-11");
  });

  it("the evening before spring forward plans the shorter day", () => {
    // 22:00 on Sat 13 Mar 2027 in New York; clocks go forward at 02:00 on 14 Mar.
    const now = new Date("2027-03-14T03:00:00Z");
    const plan = resolvePlanDate("tomorrow", "America/New_York", now);
    expect(plan.todayISODate).toBe("2027-03-13");
    expect(plan.planDate).toBe("2027-03-14");
    expect(plan.weekday).toBe(0);
  });

  it("the evening before fall back plans the longer day", () => {
    // 23:00 on Sat 6 Nov 2027 in New York (EDT); clocks go back at 02:00 on 7 Nov.
    const now = new Date("2027-11-07T03:00:00Z");
    const plan = resolvePlanDate("tomorrow", "America/New_York", now);
    expect(plan.todayISODate).toBe("2027-11-06");
    expect(plan.planDate).toBe("2027-11-07");
  });

  it("late on the evening of a fall-back day, tomorrow is still one day ahead", () => {
    // 23:30 EST on Sun 7 Nov 2027, a 25-hour day.
    const now = new Date("2027-11-08T04:30:00Z");
    const plan = resolvePlanDate("tomorrow", "America/New_York", now);
    expect(plan.todayISODate).toBe("2027-11-07");
    expect(plan.planDate).toBe("2027-11-08");
  });

  it("crosses month and year ends, and leap days", () => {
    expect(resolvePlanDate("tomorrow", "UTC", new Date("2026-12-31T21:00:00Z")).planDate).toBe("2027-01-01");
    expect(resolvePlanDate("tomorrow", "UTC", new Date("2028-02-28T21:00:00Z")).planDate).toBe("2028-02-29");
    expect(resolvePlanDate("tomorrow", "UTC", new Date("2027-02-28T21:00:00Z")).planDate).toBe("2027-03-01");
  });

  it("falls back to UTC for an unknown timezone, like getTodayISODate", () => {
    const now = new Date("2026-12-10T23:30:00Z");
    expect(resolvePlanDate("tomorrow", "Not/AZone", now)).toEqual(resolvePlanDate("tomorrow", "UTC", now));
  });
});
