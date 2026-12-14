import { describe, expect, it } from "vitest";
import { navigationItems } from "./navigation";

describe("navigationItems", () => {
  it("keeps the menu to the pages used daily", () => {
    expect(navigationItems(false).map((item) => item.label)).toEqual(["Today", "Goals", "Review", "Settings"]);
  });

  it("shows DSA only to students who turned it on", () => {
    expect(navigationItems(true).map((item) => item.href)).toEqual(["/today", "/goals", "/dsa", "/review", "/settings"]);
    expect(navigationItems(false).some((item) => item.href === "/dsa")).toBe(false);
  });
});
