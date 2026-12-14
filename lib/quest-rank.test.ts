import { describe, expect, it } from "vitest";
import { CORPS_RANKS, corpsRank, dragonBalls, focusPoints, setScore, WALLS, wallsPassed, nenStage, missionRank, powerLevel, questRank, shouldLevelUp, volleyStage } from "@/lib/quest-rank";

describe("questRank", () => {
  it("has no rank when nothing is due", () => {
    expect(questRank(0, 0)).toBeNull();
  });

  it("climbs from E to S as more of today is done", () => {
    expect(questRank(0, 5)).toBe("E");
    expect(questRank(1, 5)).toBe("D");
    expect(questRank(2, 5)).toBe("C");
    expect(questRank(3, 5)).toBe("B");
    expect(questRank(4, 5)).toBe("A");
    expect(questRank(5, 5)).toBe("S");
  });

  it("never goes past S", () => {
    expect(questRank(7, 5)).toBe("S");
  });
});

describe("shouldLevelUp", () => {
  it("plays once the whole quest is done", () => {
    expect(shouldLevelUp(3, 3, "2026-12-14", null)).toBe(true);
    expect(shouldLevelUp(2, 3, "2026-12-14", null)).toBe(false);
  });

  it("never plays for an empty day", () => {
    expect(shouldLevelUp(0, 0, "2026-12-14", null)).toBe(false);
  });

  it("plays once a day", () => {
    expect(shouldLevelUp(3, 3, "2026-12-14", "2026-12-14")).toBe(false);
    expect(shouldLevelUp(3, 3, "2026-12-15", "2026-12-14")).toBe(true);
  });
});

describe("missionRank", () => {
  it("goes from D to S as more of today is done", () => {
    expect(missionRank(0, 0)).toBeNull();
    expect(missionRank(0, 4)).toBe("D");
    expect(missionRank(1, 4)).toBe("C");
    expect(missionRank(2, 4)).toBe("B");
    expect(missionRank(3, 4)).toBe("A");
    expect(missionRank(4, 4)).toBe("S");
  });
});

describe("powerLevel", () => {
  it("passes 9000 only when every task is done", () => {
    expect(powerLevel(0, 3)).toBe(0);
    expect(powerLevel(2, 3)).toBe(6000);
    expect(powerLevel(9, 10)).toBe(8100);
    expect(powerLevel(3, 3)).toBe(9001);
    expect(powerLevel(0, 0)).toBe(0);
  });
});

describe("dragonBalls", () => {
  it("gathers all seven only when the day is complete", () => {
    expect(dragonBalls(2, 3)).toBe(4);
    expect(dragonBalls(9, 10)).toBe(6);
    expect(dragonBalls(3, 3)).toBe(7);
    expect(dragonBalls(0, 0)).toBe(0);
  });
});

describe("volleyStage", () => {
  it("moves receive, set, spike through the day", () => {
    expect(volleyStage(0, 3)).toBe("serve");
    expect(volleyStage(1, 3)).toBe("receive");
    expect(volleyStage(2, 3)).toBe("set");
    expect(volleyStage(3, 3)).toBe("spike");
    expect(volleyStage(0, 0)).toBe("serve");
  });
});

describe("corpsRank", () => {
  it("climbs one rank every 6 days of streak", () => {
    expect(corpsRank(0)).toEqual({ name: "Mizunoto", level: 0, daysToNext: 6 });
    expect(corpsRank(5).name).toBe("Mizunoto");
    expect(corpsRank(6).name).toBe("Mizunoe");
    expect(corpsRank(12)).toEqual({ name: "Kanoto", level: 2, daysToNext: 6 });
    expect(corpsRank(59).name).toBe("Kinoe");
  });

  it("reaches Hashira at a 60-day streak and stays there", () => {
    expect(corpsRank(60)).toEqual({ name: "Hashira", level: CORPS_RANKS.length - 1, daysToNext: null });
    expect(corpsRank(400).name).toBe("Hashira");
  });
});

describe("focusPoints", () => {
  it("scores one point per 1/25 of the estimate, held at set point", () => {
    expect(focusPoints(0, 90)).toBe(0);
    expect(focusPoints(40, 90)).toBe(11);
    expect(focusPoints(89, 90)).toBe(24);
    expect(focusPoints(200, 90)).toBe(24);
  });

  it("scores a point a minute without an estimate", () => {
    expect(focusPoints(7, null)).toBe(7);
    expect(focusPoints(60, 0)).toBe(24);
  });
});

describe("setScore", () => {
  it("wins wider the faster a task beats its estimate", () => {
    expect(setScore(30, 60)).toEqual({ us: 25, them: 12 });
    expect(setScore(60, 60)).toEqual({ us: 25, them: 23 });
  });

  it("goes to deuce when a task runs over, capped at 35-33", () => {
    expect(setScore(66, 60)).toEqual({ us: 27, them: 25 });
    expect(setScore(90, 60)).toEqual({ us: 31, them: 29 });
    expect(setScore(600, 60)).toEqual({ us: 35, them: 33 });
  });

  it("has no score without an estimate or logged time", () => {
    expect(setScore(30, null)).toBeNull();
    expect(setScore(0, 60)).toBeNull();
  });
});

describe("wallsPassed", () => {
  it("passes a wall per quarter of the day", () => {
    expect(wallsPassed(0, 4)).toBe(0);
    expect(wallsPassed(1, 4)).toBe(1);
    expect(wallsPassed(2, 3)).toBe(2);
    expect(wallsPassed(9, 10)).toBe(3);
  });

  it("goes beyond the walls only when every task is done", () => {
    expect(wallsPassed(3, 3)).toBe(WALLS.length);
    expect(wallsPassed(99, 100)).toBe(WALLS.length - 1);
    expect(wallsPassed(0, 0)).toBe(0);
  });
});

describe("nenStage", () => {
  it("moves through Ten, Zetsu and Ren by thirds", () => {
    expect(nenStage(0, 3)).toBe("Ten");
    expect(nenStage(1, 3)).toBe("Zetsu");
    expect(nenStage(2, 3)).toBe("Ren");
    expect(nenStage(9, 10)).toBe("Ren");
  });

  it("reaches Hatsu only when every task is done", () => {
    expect(nenStage(4, 4)).toBe("Hatsu");
    expect(nenStage(0, 0)).toBe("Ten");
  });
});
