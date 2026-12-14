"use client";

import { useSyncExternalStore } from "react";
import { animeTheme, isThemePreference, themeClasses, ANIME_THEMES, THEME_STORAGE_KEY, type AnimeThemeId, type ThemePreference } from "@/lib/theme";

// One shared value for every reader on the page (the sidebar renders a mobile
// and a desktop picker, and Today has themed panels), kept in localStorage and
// announced by event.
const CHANGE_EVENT = "theme-preference-change";

function readPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange); // another tab changed it
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function savePreference(next: ThemePreference) {
  try {
    if (next === "system") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Storage can be unavailable (private mode); the theme still applies for this visit.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Puts the preference's classes on <html> (the <head> script does the same before paint). */
export function applyPreference(preference: ThemePreference) {
  const { dark, anime } = themeClasses(preference, window.matchMedia("(prefers-color-scheme: dark)").matches);
  const classes = document.documentElement.classList;
  classes.toggle("dark", dark);
  for (const theme of ANIME_THEMES) classes.toggle(theme.id, theme.id === anime);
  matchStatusBar();
}

/** Colours the phone's status bar (and the browser's toolbar) like the theme's page. */
function matchStatusBar() {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const page = getComputedStyle(document.documentElement).getPropertyValue("--slate-50").trim();
  if (meta && page) meta.content = `rgb(${page})`;
}

/** The saved theme; "system" while rendering on the server. */
export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, readPreference, () => "system" as const);
}

/** The active anime theme's id, or null for Light, Dark and System. */
export function useAnimeTheme(): AnimeThemeId | null {
  return animeTheme(useThemePreference())?.id ?? null;
}
