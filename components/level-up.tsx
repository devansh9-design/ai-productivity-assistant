"use client";

import { useEffect, useState } from "react";
import { LEVEL_UP_STORAGE_KEY, shouldLevelUp } from "@/lib/quest-rank";
import { SOLO_THEME_CLASS } from "@/lib/theme";

const SHOW_MS = 3600;

function readLastPlayed(): string | null {
  try {
    return localStorage.getItem(LEVEL_UP_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveLastPlayed(day: string) {
  try {
    localStorage.setItem(LEVEL_UP_STORAGE_KEY, day);
  } catch {
    // Storage can be unavailable; it may then play again on the next visit today.
  }
}

/**
 * Solo Leveling theme only: a "Level up" System notification when the last of
 * today's tasks is done. Plays once a day per browser, closes itself after a
 * few seconds, and closes early on a click or Escape. In the other themes it
 * renders nothing and records nothing, so switching to Solo later still shows it.
 */
export function LevelUp({ done, total, today }: { done: number; total: number; today: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!document.documentElement.classList.contains(SOLO_THEME_CLASS)) return;
    if (!shouldLevelUp(done, total, today, readLastPlayed())) return;
    saveLastPlayed(today);
    setOpen(true);
  }, [done, total, today]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const timer = window.setTimeout(close, SHOW_MS);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="level-up-overlay" onClick={() => setOpen(false)}>
      <div role="status" aria-live="polite" className="level-up-panel">
        <span aria-hidden="true" className="level-up-ring" />
        <p className="quest-tag">[ NOTIFICATION ]</p>
        <p className="mt-2 text-sm text-slate-600">Daily quest complete</p>
        <p className="level-up-title">LEVEL UP!</p>
        <p className="quest-rank inline-block">Rank S</p>
      </div>
    </div>
  );
}
