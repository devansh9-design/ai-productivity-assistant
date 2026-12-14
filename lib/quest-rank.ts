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
