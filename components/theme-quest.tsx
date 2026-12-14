"use client";

import { dragonBalls, missionRank, powerLevel, questRank, volleyStage } from "@/lib/quest-rank";
import { useAnimeTheme } from "@/components/theme-store";
import type { AnimeThemeId } from "@/lib/theme";

type Progress = { done: number; total: number };

/** What the Tasks heading reads in each anime theme. */
const TASKS_LABEL: Partial<Record<AnimeThemeId, string>> = {
  "dragon-ball": "Training",
  "demon-slayer": "Breathing forms",
  haikyuu: "Rotation",
  naruto: "Missions",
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
  return (
    <div className="quest-panel card mt-3 p-4">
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
  );
}

const VOLLEY_STEPS = [
  { stage: "receive", label: "RECEIVE" },
  { stage: "set", label: "SET" },
  { stage: "spike", label: "SPIKE" },
] as const;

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
      </div>
      <div className="court" role="img" aria-label={`Ball at ${stage}: ${progress.done} of ${progress.total} sets won`}>
        {VOLLEY_STEPS.map((step, index) => (
          <div key={step.stage} className={`court-zone ${index === 2 ? "court-far" : ""} ${index <= reached ? "court-reached" : ""} ${index === reached ? "court-ball" : ""}`}>
            {step.label}
          </div>
        ))}
      </div>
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

const PANELS: Record<AnimeThemeId, (progress: Progress) => React.ReactNode> = {
  "solo-leveling": SoloLeveling,
  "dragon-ball": DragonBall,
  "demon-slayer": DemonSlayer,
  haikyuu: Haikyuu,
  naruto: Naruto,
};

/** Today's progress in the active anime theme's style; nothing in Light, Dark or System, or when nothing is due. */
export function ThemeQuest({ done, total }: Progress) {
  const theme = useAnimeTheme();
  if (!theme || total <= 0) return null;
  return PANELS[theme]({ done, total });
}
