/**
 * Anime themes. Each is a light or dark base (a dark one also puts "dark" on
 * <html>, so every dark-theme rule still applies) plus its own class, which
 * swaps in that theme's colours (tailwind.config.ts) and effects (globals.css).
 * The picker lists them by their anime's name.
 */
export const ANIME_THEMES = [
  { id: "solo-leveling", name: "Solo Leveling", dark: true },
  { id: "dragon-ball", name: "Dragon Ball Z", dark: false },
  { id: "demon-slayer", name: "Demon Slayer", dark: true },
  { id: "haikyuu", name: "Haikyuu!!", dark: false },
  { id: "naruto", name: "Naruto", dark: false },
  { id: "attack-on-titan", name: "Attack on Titan", dark: true },
  { id: "hunter-x-hunter", name: "Hunter x Hunter", dark: false },
  { id: "death-note", name: "Death Note", dark: true },
] as const;
export type AnimeThemeId = (typeof ANIME_THEMES)[number]["id"];
export type ThemePreference = "light" | "dark" | "system" | AnimeThemeId;

export const THEME_STORAGE_KEY = "theme";
export const THEME_PREFERENCES: ThemePreference[] = ["light", "dark", "system", ...ANIME_THEMES.map((theme) => theme.id)];

/** The Solo Leveling theme's class (its CSS predates the other anime themes). */
export const SOLO_THEME_CLASS = "solo-leveling";

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_PREFERENCES as string[]).includes(value);
}

export function animeTheme(preference: ThemePreference) {
  return ANIME_THEMES.find((theme) => theme.id === preference) ?? null;
}

/** What a preference puts on <html>: "dark" or not, and which anime theme class, given the device's mode. */
export function themeClasses(preference: ThemePreference, systemDark: boolean): { dark: boolean; anime: AnimeThemeId | null } {
  const anime = animeTheme(preference);
  if (anime) return { dark: anime.dark, anime: anime.id };
  return { dark: preference === "dark" || (preference === "system" && systemDark), anime: null };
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
const ANIME_DARK = JSON.stringify(Object.fromEntries(ANIME_THEMES.map((theme) => [theme.id, theme.dark])));
export const THEME_INIT_SCRIPT = `(function(){var c=document.documentElement.classList;try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");var a=${ANIME_DARK};var k=Object.prototype.hasOwnProperty.call(a,t);var d=k?a[t]:(t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches));c.toggle("dark",d);for(var n in a)c.toggle(n,n===t);}catch(e){}try{c.toggle("${SIDEBAR_COLLAPSED_CLASS}",localStorage.getItem("${SIDEBAR_STORAGE_KEY}")==="collapsed");}catch(e){}})();`;
