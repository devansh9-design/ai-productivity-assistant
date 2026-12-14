export type ThemePreference = "light" | "dark" | "system" | "solo-leveling";

export const THEME_STORAGE_KEY = "theme";
export const THEME_PREFERENCES: ThemePreference[] = ["light", "dark", "system", "solo-leveling"];

/**
 * Solo Leveling is a dark theme with its own palette and glow: <html> gets
 * both "dark" (so every dark-theme rule still applies) and this class, which
 * swaps in the Solo Leveling colours on top (see tailwind.config.ts).
 */
export const SOLO_THEME_CLASS = "solo-leveling";

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_PREFERENCES as string[]).includes(value);
}

/** The two classes a preference puts on <html>, given whether the device is in dark mode. */
export function themeClasses(preference: ThemePreference, systemDark: boolean): { dark: boolean; solo: boolean } {
  const solo = preference === SOLO_THEME_CLASS;
  return { dark: solo || preference === "dark" || (preference === "system" && systemDark), solo };
}

/** Desktop sidebar: stored as "collapsed" when the user hid it; anything else means shown. */
export const SIDEBAR_STORAGE_KEY = "sidebar";
export const SIDEBAR_COLLAPSED_CLASS = "sidebar-collapsed";

/**
 * Runs in <head> before the page paints, so a dark-theme user never sees a
 * flash of the light theme and a hidden sidebar never flashes open. Kept tiny
 * and self-contained: it cannot import anything. A missing, unknown or
 * unreadable theme means "system"; a missing sidebar choice means shown.
 */
export const THEME_INIT_SCRIPT = `(function(){var c=document.documentElement.classList;try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");var s=t==="${SOLO_THEME_CLASS}";var d=s||t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);c.toggle("dark",d);c.toggle("${SOLO_THEME_CLASS}",s);}catch(e){}try{c.toggle("${SIDEBAR_COLLAPSED_CLASS}",localStorage.getItem("${SIDEBAR_STORAGE_KEY}")==="collapsed");}catch(e){}})();`;
