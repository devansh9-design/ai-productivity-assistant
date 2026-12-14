"use client";

import { useEffect, useState } from "react";
import { CORPS_RANKS, corpsRank, dragonBalls, focusPoints, missionRank, powerLevel, questRank, SET_POINTS, setScore, volleyStage, WALLS, wallsPassed, NEN_STAGES, nenStage } from "@/lib/quest-rank";
import { useAnimeTheme } from "@/components/theme-store";
import type { AnimeThemeId } from "@/lib/theme";

/** The task whose timer is running: its title, estimate, minutes logged before this session, and when this session started. */
export type LiveTask = { title: string; estimate: number | null; minutes: number; startedAt: string };

/**
 * `streak`: consecutive days with a completed task (lib/analytics/metrics.ts).
 * `live`: the task being timed right now, if any.
 */
type Progress = { done: number; total: number; streak: number; live?: LiveTask | null };

/** Minutes logged plus the running session's elapsed time, re-read every 30 seconds. */
function useLiveMinutes(minutes: number, startedAt: string | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, [startedAt]);
  if (!startedAt) return minutes;
  return minutes + Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 60_000));
}

/** What the Tasks heading reads in each anime theme. */
const TASKS_LABEL: Partial<Record<AnimeThemeId, string>> = {
  "dragon-ball": "Training",
  "demon-slayer": "Breathing forms",
  haikyuu: "Rotation",
  naruto: "Missions",
  "attack-on-titan": "Expedition orders",
  "hunter-x-hunter": "Exam phases",
  "death-note": "Entries",
};

/** The Tasks heading: "Tasks", or the anime theme's own word for them. */
export function TasksLabel() {
  const theme = useAnimeTheme();
  return <>{(theme && TASKS_LABEL[theme]) ?? "Tasks"}</>;
}

const percent = ({ done, total }: Progress) => Math.round((Math.min(done, total) / total) * 100);

function Bar({ progress, label, className }: { progress: Progress; label: string; className: string }) {
  return (
    <div className={className} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
      <span style={{ width: `${percent(progress)}%` }} />
    </div>
  );
}

function SoloLeveling(progress: Progress) {
  return (
    <div className="quest-panel card mt-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="quest-tag">[ DAILY QUEST ]</p>
        <p className="quest-rank">Rank {questRank(progress.done, progress.total)}</p>
      </div>
      <Bar progress={progress} label="Daily quest" className="quest-bar mt-3" />
    </div>
  );
}

function DragonBall(progress: Progress) {
  const balls = dragonBalls(progress.done, progress.total);
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <div className="scouter">
        <div className="flex justify-between text-[11px] tracking-[0.2em]"><span>SCOUTER</span><span>TRAINING</span></div>
        <p className="mt-2 text-[11px] opacity-80">POWER LEVEL</p>
        <p className="text-2xl">{powerLevel(progress.done, progress.total).toLocaleString("en-US")}</p>
        <Bar progress={progress} label="Power level" className="scouter-bar mt-1" />
      </div>
      <div className="quest-panel card p-4">
        <p className="text-[11px] font-semibold tracking-[0.2em] text-indigo-600">DRAGON BALLS</p>
        <div className="mt-3 flex flex-wrap gap-1.5" aria-hidden="true">
          {Array.from({ length: 7 }, (_, index) => (
            <span key={index} className={index < balls ? "dragon-ball-orb" : "dragon-ball-orb dragon-ball-orb-empty"}>{index < balls ? "★" : ""}</span>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">{balls} of 7 gathered{balls < 7 ? " · finish today to collect all" : ""}</p>
      </div>
    </div>
  );
}

function DemonSlayer(progress: Progress) {
  const rank = corpsRank(progress.streak);
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="quest-panel card p-4">
        <div className="flex justify-between text-[11px] tracking-[0.2em]">
          <span className="font-semibold text-orange-400">NICHIRIN BLADE</span>
          <span className="text-slate-500">{progress.done} of {progress.total} forms</span>
        </div>
        <div className="mt-3 flex items-center" aria-hidden="true">
          <span className="blade-handle" /><span className="blade-guard" />
          <Bar progress={progress} label="Nichirin blade" className="blade" />
        </div>
        <p className="mt-2 text-xs text-slate-500">The blade takes colour as you finish each form</p>
      </div>
      <div className="quest-panel card p-4">
        <p className="text-[11px] tracking-[0.2em] text-slate-500">CORPS RANK</p>
        <p className="mt-1 text-lg font-semibold text-slate-900">{rank.name}</p>
        <p className="text-xs text-indigo-600">
          {progress.streak}-day streak · {rank.daysToNext === null ? "Hashira reached" : `${CORPS_RANKS[rank.level + 1]} in ${rank.daysToNext} ${rank.daysToNext === 1 ? "day" : "days"}`}
        </p>
        <div className="corps-ladder mt-2" role="img" aria-label={`Rank ${rank.level + 1} of ${CORPS_RANKS.length}`}>
          {CORPS_RANKS.map((name, index) => (
            <span key={name} className={index === CORPS_RANKS.length - 1 ? "corps-hashira" : index <= rank.level ? "corps-earned" : ""} />
          ))}
        </div>
      </div>
    </div>
  );
}

const VOLLEY_STEPS = [
  { stage: "receive", label: "RECEIVE" },
  { stage: "set", label: "SET" },
  { stage: "spike", label: "SPIKE" },
] as const;

function LivePoints({ live, set }: { live: LiveTask; set: number }) {
  const minutes = useLiveMinutes(live.minutes, live.startedAt);
  const points = focusPoints(minutes, live.estimate);
  return (
    <div>
      <div className="flex justify-between gap-3 text-xs text-slate-500">
        <span className="truncate">Set {set} points · {live.title}</span>
        <span className="shrink-0 font-mono text-slate-900">{points} – {SET_POINTS}</span>
      </div>
      <div className="quest-bar mt-1" role="progressbar" aria-label={`Set ${set} points`} aria-valuemin={0} aria-valuemax={SET_POINTS} aria-valuenow={points}>
        <span style={{ width: `${(points / SET_POINTS) * 100}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-slate-500">
        Points come from focus time: {minutes} {live.estimate ? `of ${live.estimate} min` : "min, one a minute"} · set point holds at {SET_POINTS - 1} until you tick it off
      </p>
    </div>
  );
}

function Haikyuu(progress: Progress) {
  const stage = volleyStage(progress.done, progress.total);
  const reached = VOLLEY_STEPS.findIndex((step) => step.stage === stage);
  const current = Math.min(progress.done + 1, progress.total);
  return (
    <div className="mt-3 space-y-3">
      <div className="score-bug">
        <span className="score-bug-dark">TODAY</span>
        <span className="score-bug-orange">YOU {progress.done}</span>
        <span>{progress.done >= progress.total ? "FINAL" : `SET ${current}`}</span>
        <span className="font-mono">of {progress.total}</span>
        <span className="score-bug-dark ml-auto" title="Days in a row with a task done">RALLY {progress.streak}</span>
      </div>
      <div className="court" role="img" aria-label={`Ball at ${stage}: ${progress.done} of ${progress.total} sets won`}>
        {VOLLEY_STEPS.map((step, index) => (
          <div key={step.stage} className={`court-zone ${index === 2 ? "court-far" : ""} ${index <= reached ? "court-reached" : ""} ${index === reached ? "court-ball" : ""}`}>
            {step.label}
          </div>
        ))}
      </div>
      {progress.live && progress.done < progress.total && <LivePoints live={progress.live} set={current} />}
    </div>
  );
}

function Naruto(progress: Progress) {
  return (
    <div className="quest-panel card mt-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-semibold tracking-[0.2em] text-indigo-600">MISSION SCROLL</p>
        <p className="mission-rank">{missionRank(progress.done, progress.total)}-rank</p>
      </div>
      <Bar progress={progress} label="Mission" className="quest-bar mt-3" />
    </div>
  );
}

function AttackOnTitan(progress: Progress) {
  const passed = wallsPassed(progress.done, progress.total);
  return (
    <div className="quest-panel card mt-3 p-4">
      <div className="flex justify-between text-[11px] tracking-[0.2em]">
        <span className="font-semibold text-indigo-600">EXPEDITION</span>
        <span className="text-slate-500">{progress.done} of {progress.total} orders cleared</span>
      </div>
      <ol className="walls mt-3" aria-label={passed === 0 ? "Inside the walls" : `Passed ${WALLS.slice(0, passed).join(", ")}`}>
        {WALLS.map((wall, index) => (
          <li key={wall} className={index < passed ? "wall wall-passed" : "wall"}>{wall === "Beyond" ? wall : `Wall ${wall}`}</li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-slate-500">
        {passed === WALLS.length ? "Beyond the walls: every order cleared" : `Next: ${WALLS[passed] === "Beyond" ? "beyond the walls, when every order is cleared" : `Wall ${WALLS[passed]}`}`}
      </p>
    </div>
  );
}

/** Phase pips show up to this many tasks; past it the phase line says it all. */
const MAX_PHASE_PIPS = 8;

function HunterXHunter(progress: Progress) {
  const stage = nenStage(progress.done, progress.total);
  const passedAll = progress.done >= progress.total;
  return (
    <div className="quest-panel card mt-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-semibold tracking-[0.2em] text-indigo-600">HUNTER EXAM</p>
        <p className="text-xs text-slate-500">
          {passedAll ? `All ${progress.total} phases passed` : `Phase ${progress.done + 1} of ${progress.total}`}
        </p>
      </div>
      {progress.total <= MAX_PHASE_PIPS && (
        <ol className="phase-pips mt-3" aria-hidden="true">
          {Array.from({ length: progress.total }, (_, index) => (
            <li key={index} className={index < progress.done ? "phase-pip phase-passed" : index === progress.done ? "phase-pip phase-current" : "phase-pip"} />
          ))}
        </ol>
      )}
      <div className="mt-3 flex items-baseline justify-between text-xs">
        <span className="text-slate-500">Aura</span>
        <span className="nen-stages">
          {NEN_STAGES.map((name) => <span key={name} className={name === stage ? "nen-stage nen-current" : "nen-stage"}>{name}</span>)}
        </span>
      </div>
      <Bar progress={progress} label="Aura" className="quest-bar aura-bar mt-1" />
    </div>
  );
}

function DeathNote(progress: Progress) {
  return (
    <div className="quest-panel card notebook mt-3 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="notebook-title">How to use it</p>
        <p className="text-xs text-slate-500">{progress.done} of {progress.total} {progress.total === 1 ? "entry" : "entries"} struck</p>
      </div>
      <p className="notebook-rule mt-2">I. A task written in this notebook will be done today.</p>
      <Bar progress={progress} label="Entries struck" className="quest-bar mt-3" />
    </div>
  );
}

const PANELS: Record<AnimeThemeId, (progress: Progress) => React.ReactNode> = {
  "solo-leveling": SoloLeveling,
  "dragon-ball": DragonBall,
  "demon-slayer": DemonSlayer,
  haikyuu: Haikyuu,
  naruto: Naruto,
  "attack-on-titan": AttackOnTitan,
  "hunter-x-hunter": HunterXHunter,
  "death-note": DeathNote,
};

/** Today's progress in the active anime theme's style; nothing in Light, Dark or System, or when nothing is due. */
export function ThemeQuest({ done, total, streak, live = null }: Progress) {
  const theme = useAnimeTheme();
  if (!theme || total <= 0) return null;
  return PANELS[theme]({ done, total, streak, live });
}

/**
 * Haikyuu!! theme only, on a task row: a finished task's set score (25-18 and
 * the like, from its time against its estimate), or, while its timer runs, the
 * live points of the set being played. Nothing in other themes.
 */
export function SetScore({ done, minutes, estimate, startedAt }: { done: boolean; minutes: number; estimate: number | null; startedAt: string | null }) {
  const theme = useAnimeTheme();
  const live = useLiveMinutes(minutes, done ? null : startedAt);
  if (theme !== "haikyuu") return null;
  if (done) {
    const score = setScore(minutes, estimate);
    return (
      <span className="set-score" title={score ? "Set score: the other side's points come from the time taken against the estimate" : undefined}>
        {score ? `${score.us} – ${score.them}` : "Set won"}
      </span>
    );
  }
  if (!startedAt) return null;
  return <span className="set-score set-score-live">{focusPoints(live, estimate)} – serving</span>;
}

/** The add-task button's label: "Write" in the Death Note theme, else "Add". */
export function AddTaskLabel() {
  return useAnimeTheme() === "death-note" ? "Write" : "Add";
}
