export type QuestRank = "E" | "D" | "C" | "B" | "A" | "S";

/**
 * The Solo Leveling theme's rank for today: how much of today's tasks are done,
 * from E (under a fifth) up to S (all of them). Null when nothing is due.
 */
export function questRank(done: number, total: number): QuestRank | null {
  if (total <= 0) return null;
  const share = Math.min(done, total) / total;
  if (share >= 1) return "S";
  if (share >= 0.8) return "A";
  if (share >= 0.6) return "B";
  if (share >= 0.4) return "C";
  if (share >= 0.2) return "D";
  return "E";
}

/** localStorage key holding the last day (YYYY-MM-DD) the level-up played. */
export const LEVEL_UP_STORAGE_KEY = "quest-level-up";

/**
 * Whether to play the level-up: today's quest is complete (at least one task,
 * all done) and it has not already played today in this browser.
 */
export function shouldLevelUp(done: number, total: number, today: string, lastPlayed: string | null): boolean {
  return total > 0 && done >= total && lastPlayed !== today;
}

export type MissionRank = "D" | "C" | "B" | "A" | "S";

/** Naruto theme: today's mission rank, D (under a quarter done) up to S (all done). Null when nothing is due. */
export function missionRank(done: number, total: number): MissionRank | null {
  if (total <= 0) return null;
  const share = Math.min(done, total) / total;
  if (share >= 1) return "S";
  if (share >= 0.75) return "A";
  if (share >= 0.5) return "B";
  if (share >= 0.25) return "C";
  return "D";
}

/**
 * Dragon Ball Z theme: the scouter's power level. It climbs in hundreds with
 * the share done and passes 9,000 only on the last task, so "it's over 9000"
 * always lands when the day is complete.
 */
export function powerLevel(done: number, total: number): number {
  if (total <= 0) return 0;
  if (done >= total) return 9001;
  return Math.round((9000 * done) / total / 100) * 100;
}

/** Dragon Ball Z theme: how many of the 7 Dragon Balls are gathered; all 7 only when the day is complete. */
export function dragonBalls(done: number, total: number): number {
  if (total <= 0) return 0;
  if (done >= total) return 7;
  return Math.floor((7 * done) / total);
}

export type VolleyStage = "serve" | "receive" | "set" | "spike";

/** Haikyuu!! theme: where the ball is, from the share done: receive at a third, set at two thirds, spike when complete. */
export function volleyStage(done: number, total: number): VolleyStage {
  if (total <= 0) return "serve";
  if (done >= total) return "spike";
  if (done * 3 >= total * 2) return "set";
  if (done * 3 >= total) return "receive";
  return "serve";
}

/** Demon Slayer Corps ranks, lowest first; Hashira is the top. */
export const CORPS_RANKS = [
  "Mizunoto", "Mizunoe", "Kanoto", "Kanoe", "Tsuchinoto", "Tsuchinoe", "Hinoto", "Hinoe", "Kinoto", "Kinoe", "Hashira",
] as const;
export const DAYS_PER_CORPS_RANK = 6;

/**
 * Demon Slayer theme: the Corps rank earned by the current day streak, one
 * rank every 6 days, so Hashira takes a 60-day streak. `daysToNext` is null at Hashira.
 */
export function corpsRank(streak: number): { name: (typeof CORPS_RANKS)[number]; level: number; daysToNext: number | null } {
  const level = Math.min(Math.floor(Math.max(streak, 0) / DAYS_PER_CORPS_RANK), CORPS_RANKS.length - 1);
  const top = level === CORPS_RANKS.length - 1;
  return { name: CORPS_RANKS[level], level, daysToNext: top ? null : (level + 1) * DAYS_PER_CORPS_RANK - Math.max(streak, 0) };
}
