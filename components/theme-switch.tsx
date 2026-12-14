"use client";

import { useEffect } from "react";
import { ANIME_THEMES, isThemePreference } from "@/lib/theme";
import { applyPreference, savePreference, useThemePreference } from "@/components/theme-store";

/**
 * The theme dropdown: Light / Dark / System, then the anime themes by name.
 * The choice is kept in this browser only (it is a display preference, not
 * account data); "System" follows the device and updates live when it switches.
 */
export function ThemeSwitch() {
  const preference = useThemePreference();

  useEffect(() => {
    applyPreference(preference);
    if (preference !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => applyPreference("system");
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [preference]);

  return (
    <label className="block px-3 text-xs font-medium text-slate-500">
      Theme
      <select value={preference} className="input mt-1 py-1.5 text-sm"
        onChange={(event) => { if (isThemePreference(event.target.value)) savePreference(event.target.value); }}>
        <optgroup label="Standard">
          <option value="light">Light</option>
          <option value="dark">Dark</option>
          <option value="system">System</option>
        </optgroup>
        <optgroup label="Anime">
          {ANIME_THEMES.map((theme) => <option key={theme.id} value={theme.id}>{theme.name}</option>)}
        </optgroup>
      </select>
    </label>
  );
}
