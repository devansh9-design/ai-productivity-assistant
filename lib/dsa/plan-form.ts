// Pure helpers behind the DSA study plan card (components/dsa-manager.tsx).

export type SheetId = "custom-leetcode-starter" | "striver-a2z" | "love-babbar-450" | "competitive-programming-roadmap";
export type ListChoice = "auto" | SheetId;
export type SheetEntry = { entry_id: string; title: string; group: string; problem_id?: string | null; paid_only?: boolean | null };

export const LIST_CHOICES: [ListChoice, string][] = [
  ["auto", "Pick the best list for me"],
  ["striver-a2z", "Striver A2Z"],
  ["love-babbar-450", "Love Babbar 450"],
  ["competitive-programming-roadmap", "Competitive programming roadmap"],
  ["custom-leetcode-starter", "Choose topics myself"],
];

export const LIST_NAMES: Record<SheetId, string> = {
  "custom-leetcode-starter": "Core topics",
  "striver-a2z": "Striver A2Z",
  "love-babbar-450": "Love Babbar 450",
  "competitive-programming-roadmap": "Competitive programming roadmap",
};

// Plain-language reasons for the automatic pick; the rules themselves live in the scheduler.
export const LIST_REASONS: Record<SheetId, string> = {
  "custom-leetcode-starter": "your time is short, so it focuses on the most important topics",
  "striver-a2z": "it builds the basics step by step",
  "love-babbar-450": "it covers a broad range of common interview questions",
  "competitive-programming-roadmap": "it is a tiered roadmap made for competitive programming",
};

export const DURATIONS: [string, number][] = [["2 weeks", 14], ["1 month", 30], ["3 months", 90]];
export const DAILY_MINUTES = [30, 45, 60, 90, 120];
export const DEFAULT_PLAN_DAYS = 28;
export const FIXED_SEED = 42;

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}

/** Days from start to end, counting both. */
export function daysInclusive(start: string, end: string): number {
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
}

/** The goal's own deadline when it is still ahead, otherwise four weeks from today. */
export function defaultDeadline(today: string, goalDeadline: string | null): string {
  if (goalDeadline && goalDeadline > today && daysInclusive(today, goalDeadline) <= 366) return goalDeadline;
  return addDays(today, DEFAULT_PLAN_DAYS - 1);
}

/**
 * Entries a student can open. The scheduler refuses premium or unconfirmed problems unless the
 * student approves them, so without approval those entries are left out and counted instead.
 */
export function accessibleEntries(entries: SheetEntry[], options: { paid: boolean; unknown: boolean }) {
  const kept: string[] = [];
  const paid = new Set<string>();
  const unknown = new Set<string>();
  for (const entry of entries) {
    const key = entry.problem_id ?? entry.entry_id;
    if (entry.paid_only === true && !options.paid) paid.add(key);
    else if (entry.paid_only == null && !options.unknown) unknown.add(key);
    else kept.push(entry.entry_id);
  }
  return { kept, leftOutPaid: paid.size, leftOutUnknown: unknown.size };
}

export function leftOutMessage(paid: number, unknown: number): string {
  const parts: string[] = [];
  if (paid) parts.push(`${paid} LeetCode Premium problem${paid === 1 ? " was" : "s were"} left out (tick "I have LeetCode Premium" under More options to include them)`);
  if (unknown) parts.push(`${unknown} problem${unknown === 1 ? " was" : "s were"} left out because we couldn't confirm ${unknown === 1 ? "it is" : "they are"} free`);
  return parts.length ? `${parts.join("; ")}.` : "";
}
