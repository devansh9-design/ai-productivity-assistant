import { describe, expect, it } from "vitest";
import { questRank, shouldLevelUp } from "@/lib/quest-rank";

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
