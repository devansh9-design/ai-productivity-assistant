import { describe, expect, it } from "vitest";
import { questRank } from "@/lib/quest-rank";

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
