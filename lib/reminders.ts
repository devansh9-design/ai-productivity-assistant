/**
 * Daily reminders for the Android app (components/native-reminders.tsx). They
 * are scheduled on the phone itself, a week ahead, so they arrive even when
 * the app hasn't been opened. Times are the phone's local time.
 *
 * - Morning ("Plan your day") at the morning time.
 * - Evening at the evening time: for today, how many tasks are left, or
 *   nothing if they're all done; for later days a general nudge, rewritten
 *   with real numbers whenever Today is opened.
 */

export const REMINDER_SETTINGS_KEY = "reminders";
export const TODAY_SNAPSHOT_KEY = "reminders-today";

/** Times are "HH:MM"; null turns that reminder off. */
export type ReminderSettings = { enabled: boolean; morning: string | null; evening: string | null };
export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = { enabled: false, morning: "08:00", evening: "20:00" };

/** Today's progress as last seen on the Today page; `date` is the phone's local YYYY-MM-DD. */
export type TodaySnapshot = { date: string; done: number; total: number };

export type Reminder = { id: number; at: Date; title: string; body: string; url: string };

/** How many days ahead to schedule (today included). */
export const REMINDER_DAYS = 7;

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isReminderTime(value: unknown): value is string {
  return typeof value === "string" && TIME.test(value);
}

/** Reads saved settings, falling back to the defaults for anything missing or malformed. */
export function parseReminderSettings(raw: string | null): ReminderSettings {
  try {
    const value = raw ? JSON.parse(raw) : null;
    if (!value || typeof value !== "object") return DEFAULT_REMINDER_SETTINGS;
    return {
      enabled: value.enabled === true,
      morning: value.morning === null ? null : isReminderTime(value.morning) ? value.morning : DEFAULT_REMINDER_SETTINGS.morning,
      evening: value.evening === null ? null : isReminderTime(value.evening) ? value.evening : DEFAULT_REMINDER_SETTINGS.evening,
    };
  } catch {
    return DEFAULT_REMINDER_SETTINGS;
  }
}

/** The local YYYY-MM-DD of a date. */
export function localDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function at(day: Date, time: string): Date {
  const [hours, minutes] = time.split(":").map(Number);
  const result = new Date(day);
  result.setHours(hours, minutes, 0, 0);
  return result;
}

/** Stable ids, so rescheduling replaces rather than duplicates: 1000 + day * 2 + (0 morning, 1 evening). */
function reminderId(dayIndex: number, kind: "morning" | "evening"): number {
  return 1000 + dayIndex * 2 + (kind === "morning" ? 0 : 1);
}

function eveningCopy(today: TodaySnapshot | null): { title: string; body: string } | null {
  if (!today || today.total <= 0) {
    return { title: "How did today go?", body: "Open Today to tick off what you finished and keep your streak going." };
  }
  if (today.done >= today.total) return null;
  const left = today.total - today.done;
  return {
    title: `${left} ${left === 1 ? "task" : "tasks"} left today`,
    body: `You've done ${today.done} of ${today.total}. There's still time to finish.`,
  };
}

/** Every reminder to schedule from `now`, soonest first; none when turned off. */
export function planReminders(settings: ReminderSettings, now: Date, today: TodaySnapshot | null, days = REMINDER_DAYS): Reminder[] {
  if (!settings.enabled) return [];
  const todaySnapshot = today && today.date === localDate(now) ? today : null;
  const reminders: Reminder[] = [];
  for (let dayIndex = 0; dayIndex < days; dayIndex++) {
    const day = new Date(now);
    day.setDate(now.getDate() + dayIndex);
    if (settings.morning) {
      const when = at(day, settings.morning);
      if (when > now) {
        reminders.push({ id: reminderId(dayIndex, "morning"), at: when, title: "Plan your day", body: "Tell Assistant your free time and energy to get today's plan.", url: "/today" });
      }
    }
    if (settings.evening) {
      const when = at(day, settings.evening);
      const copy = dayIndex === 0 ? eveningCopy(todaySnapshot) : eveningCopy(null);
      if (when > now && copy) reminders.push({ id: reminderId(dayIndex, "evening"), at: when, ...copy, url: "/today" });
    }
  }
  return reminders.sort((a, b) => a.at.getTime() - b.at.getTime());
}
