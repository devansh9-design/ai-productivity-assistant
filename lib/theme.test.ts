import { describe, it, expect } from "vitest";
import { SIDEBAR_COLLAPSED_CLASS, SIDEBAR_STORAGE_KEY, ANIME_THEMES, SOLO_THEME_CLASS, THEME_INIT_SCRIPT, THEME_PREFERENCES, THEME_STORAGE_KEY, isThemePreference, themeClasses } from "@/lib/theme";

/** Runs the <head> script against a fake browser and returns the classes it set on <html>. */
function runInit(stored: Record<string, string | null>, systemDark: boolean, storageThrows = false): Set<string> {
  const classes = new Set<string>();
  const window = { matchMedia: (query: string) => ({ matches: query.includes("dark") && systemDark }) };
  const localStorage = { getItem: (key: string) => { if (storageThrows) throw new Error("blocked"); return stored[key] ?? null; } };
  const document = { documentElement: { classList: { toggle: (name: string, on: boolean) => { if (on) classes.add(name); else classes.delete(name); } } } };
  new Function("window", "localStorage", "document", THEME_INIT_SCRIPT)(window, localStorage, document);
  return classes;
}

const theme = (value: string | null) => ({ [THEME_STORAGE_KEY]: value });

describe("THEME_INIT_SCRIPT", () => {
  it("uses the saved theme over the device setting", () => {
    expect(runInit(theme("dark"), false).has("dark")).toBe(true);
    expect(runInit(theme("light"), true).has("dark")).toBe(false);
  });

  it("follows the device when no valid theme is saved", () => {
    expect(runInit(theme(null), true).has("dark")).toBe(true);
    expect(runInit(theme(null), false).has("dark")).toBe(false);
    expect(runInit(theme("purple"), true).has("dark")).toBe(true);
  });

  it("puts the Solo Leveling theme on top of dark, whatever the device says", () => {
    const classes = runInit(theme("solo-leveling"), false);
    expect(classes.has("dark")).toBe(true);
    expect(classes.has(SOLO_THEME_CLASS)).toBe(true);
    expect(runInit(theme("dark"), true).has(SOLO_THEME_CLASS)).toBe(false);
  });

  it("restores a collapsed sidebar, and shows it by default", () => {
    expect(runInit({ [SIDEBAR_STORAGE_KEY]: "collapsed" }, false).has(SIDEBAR_COLLAPSED_CLASS)).toBe(true);
    expect(runInit({}, false).has(SIDEBAR_COLLAPSED_CLASS)).toBe(false);
    expect(runInit({ [SIDEBAR_STORAGE_KEY]: "open" }, false).has(SIDEBAR_COLLAPSED_CLASS)).toBe(false);
  });

  it("never breaks the page when storage is blocked", () => {
    expect(() => runInit({}, true, true)).not.toThrow();
  });
});

describe("isThemePreference", () => {
  it("accepts the standard choices and every anime theme", () => {
    expect(["light", "dark", "system", "solo-leveling", "dragon-ball", "demon-slayer", "haikyuu", "naruto", "attack-on-titan", "hunter-x-hunter", "death-note"].every(isThemePreference)).toBe(true);
    expect(isThemePreference("auto")).toBe(false);
    expect(isThemePreference(null)).toBe(false);
  });
});

describe("themeClasses", () => {
  it("matches the <head> script for every choice", () => {
    for (const preference of THEME_PREFERENCES) {
      for (const systemDark of [true, false]) {
        const classes = runInit(theme(preference), systemDark);
        const expected = themeClasses(preference, systemDark);
        expect(classes.has("dark")).toBe(expected.dark);
        for (const anime of ANIME_THEMES) expect(classes.has(anime.id)).toBe(anime.id === expected.anime);
      }
    }
  });

  it("gives each anime theme its own base, whatever the device says", () => {
    for (const systemDark of [true, false]) {
      expect(themeClasses("demon-slayer", systemDark)).toEqual({ dark: true, anime: "demon-slayer" });
      expect(themeClasses("naruto", systemDark)).toEqual({ dark: false, anime: "naruto" });
    }
  });

  it("lists every anime theme under a unique name", () => {
    expect(new Set(ANIME_THEMES.map((anime) => anime.name)).size).toBe(ANIME_THEMES.length);
  });
});
