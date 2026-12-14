"use client";

import { useEffect, useState } from "react";
import { corpsRank, LEVEL_UP_STORAGE_KEY, shouldLevelUp } from "@/lib/quest-rank";
import { useAnimeTheme } from "@/components/theme-store";
import type { AnimeThemeId } from "@/lib/theme";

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

/** Counts up to `target` over about a second (at once when motion is reduced). */
function useCountUp(target: number) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setValue(target);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min((now - start) / 1100, 1);
      setValue(Math.round(target * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return value;
}

function SoloLeveling() {
  return (
    <div className="level-up-panel">
      <span aria-hidden="true" className="level-up-ring" />
      <p className="quest-tag">[ NOTIFICATION ]</p>
      <p className="mt-2 text-sm text-slate-600">Daily quest complete</p>
      <p className="level-up-title">LEVEL UP!</p>
      <p className="quest-rank inline-block">Rank S</p>
    </div>
  );
}

function DragonBall() {
  const power = useCountUp(9001);
  return (
    <div className="over-9000-panel">
      <span aria-hidden="true" className="over-9000-crack" />
      <p className="text-[11px] tracking-[0.2em] text-[#86c79c]">ALL 7 DRAGON BALLS GATHERED</p>
      <p className="mt-1 font-mono text-lg text-[#4ade80]">POWER LEVEL {power.toLocaleString("en-US")}</p>
      <p className="over-9000-title">IT&apos;S OVER 9000!</p>
    </div>
  );
}

function DemonSlayer({ total, streak }: { total: number; streak: number }) {
  return (
    <div className="sunrise-panel">
      <span aria-hidden="true" className="sunrise-slash" />
      <p className="text-[11px] tracking-[0.25em] text-[#6fcf9f]">EVERY FORM COMPLETE</p>
      <p className="sunrise-title">THE SUN RISES</p>
      <p className="text-xs text-[#f6c89f]">Total concentration held · {total} {total === 1 ? "form" : "forms"}</p>
      <p className="mt-1 text-xs text-[#6fcf9f]">Corps rank: {corpsRank(streak).name} · {streak}-day streak</p>
    </div>
  );
}

function Haikyuu({ total, streak }: { total: number; streak: number }) {
  return (
    <div className="match-panel">
      <span aria-hidden="true" className="match-ball" />
      {Array.from({ length: 12 }, (_, index) => <span key={index} aria-hidden="true" className="confetti" style={{ left: `${(index * 8.3) % 100}%`, animationDelay: `${(index % 4) * 120}ms` }} />)}
      <p className="match-final">FINAL · {total} – 0</p>
      <p className="match-title">MATCH WON</p>
      <p className="mt-1 text-xs text-[#4d4d4d]">Rally: {streak} {streak === 1 ? "day" : "days"} in a row</p>
      <p className="match-fly">FLY</p>
    </div>
  );
}

function Naruto() {
  return (
    <div className="mission-panel">
      <span aria-hidden="true" className="smoke smoke-1" /><span aria-hidden="true" className="smoke smoke-2" /><span aria-hidden="true" className="smoke smoke-3" />
      {Array.from({ length: 8 }, (_, index) => <span key={index} aria-hidden="true" className="leaf" style={{ left: `${10 + index * 11}%`, animationDelay: `${index * 90}ms` }} />)}
      <p className="text-[11px] font-semibold tracking-[0.25em] text-[#c2410c]">ALL TASKS CLEARED</p>
      <p className="mission-title">MISSION COMPLETE</p>
      <p className="mission-rank inline-block">S-rank</p>
    </div>
  );
}

function AttackOnTitan({ total }: { total: number }) {
  return (
    <div className="expedition-panel">
      <span aria-hidden="true" className="expedition-gate" />
      {Array.from({ length: 10 }, (_, index) => <span key={index} aria-hidden="true" className="dust" style={{ left: `${5 + index * 9.5}%`, animationDelay: `${600 + (index % 5) * 110}ms` }} />)}
      <p className="text-[11px] tracking-[0.3em] text-[#c8b78e]">ALL WALLS PASSED</p>
      <p className="expedition-title">EXPEDITION COMPLETE</p>
      <p className="text-xs text-[#aaa490]">{total} {total === 1 ? "order" : "orders"} cleared today</p>
    </div>
  );
}

function HunterXHunter({ total }: { total: number }) {
  return (
    <div className="license-card">
      <span aria-hidden="true" className="license-shine" />
      <p className="text-[11px] tracking-[0.3em] text-[#e9cf7a]">HUNTER LICENSE</p>
      <p className="license-title">EXAM PASSED</p>
      <p className="text-xs text-[#a3a3a3]">All {total} {total === 1 ? "phase" : "phases"} cleared · Aura: Hatsu</p>
    </div>
  );
}

function DeathNote({ total }: { total: number }) {
  return (
    <div className="planned-page">
      <p className="planned-line">{total} {total === 1 ? "entry" : "entries"} written. {total} done.<span aria-hidden="true" className="planned-strike" /></p>
      <p className="planned-title">Just as planned.</p>
    </div>
  );
}

const ANNOUNCEMENTS: Record<AnimeThemeId, string> = {
  "solo-leveling": "Daily quest complete. Level up!",
  "dragon-ball": "All seven Dragon Balls gathered. It's over 9000!",
  "demon-slayer": "Every form complete. The sun rises.",
  haikyuu: "Match won.",
  naruto: "Mission complete. S-rank.",
  "attack-on-titan": "All walls passed. Expedition complete.",
  "hunter-x-hunter": "Hunter Exam passed. License earned.",
  "death-note": "Every entry done. Just as planned.",
};

/**
 * Anime themes only: the theme's day-complete moment when the last of today's
 * tasks is done (Level up, It's over 9000, The sun rises, Match won, Mission
 * complete, Expedition complete, Exam passed,
 * Just as planned). Plays once a day per browser, closes itself after a few seconds,
 * and closes early on a click or Escape. In Light, Dark and System it renders
 * nothing and records nothing, so switching to an anime theme later still shows it.
 */
export function LevelUp({ done, total, today, streak }: { done: number; total: number; today: string; streak: number }) {
  const theme = useAnimeTheme();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!theme) return;
    if (!shouldLevelUp(done, total, today, readLastPlayed())) return;
    saveLastPlayed(today);
    setOpen(true);
  }, [theme, done, total, today]);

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

  if (!open || !theme) return null;
  return (
    <div className={`level-up-overlay level-up-${theme}`} onClick={() => setOpen(false)}>
      <p className="sr-only" role="status" aria-live="polite">{ANNOUNCEMENTS[theme]}</p>
      <div aria-hidden="true">
        {theme === "solo-leveling" && <SoloLeveling />}
        {theme === "dragon-ball" && <DragonBall />}
        {theme === "demon-slayer" && <DemonSlayer total={total} streak={streak} />}
        {theme === "haikyuu" && <Haikyuu total={total} streak={streak} />}
        {theme === "naruto" && <Naruto />}
        {theme === "attack-on-titan" && <AttackOnTitan total={total} />}
        {theme === "hunter-x-hunter" && <HunterXHunter total={total} />}
        {theme === "death-note" && <DeathNote total={total} />}
      </div>
    </div>
  );
}
