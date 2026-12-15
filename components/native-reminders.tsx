"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Capacitor } from "@capacitor/core";
import {
  localDate,
  parseReminderSettings,
  planReminders,
  REMINDER_SETTINGS_KEY,
  TODAY_SNAPSHOT_KEY,
  type ReminderSettings,
  type TodaySnapshot,
} from "@/lib/reminders";

/*
 * The Android app's native side (capacitor.config.ts). On the website every
 * export here renders nothing and does nothing.
 *
 * Reminders are local notifications, scheduled on the phone a week ahead by
 * lib/reminders.ts and rewritten whenever Today is opened, Settings change,
 * or the app comes back to the foreground.
 */

const CHANNEL_ID = "reminders";
/** lib/reminders.ts ids run from 1000; anything in this range is ours to replace. */
const OUR_IDS = (id: number) => id >= 1000 && id < 1100;

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

function readSettings(): ReminderSettings {
  try {
    return parseReminderSettings(localStorage.getItem(REMINDER_SETTINGS_KEY));
  } catch {
    return parseReminderSettings(null);
  }
}

function readSnapshot(): TodaySnapshot | null {
  try {
    const raw = localStorage.getItem(TODAY_SNAPSHOT_KEY);
    return raw ? (JSON.parse(raw) as TodaySnapshot) : null;
  } catch {
    return null;
  }
}

/** Cancels our pending reminders and schedules the current plan (none when off or not allowed). */
async function syncReminders(): Promise<void> {
  if (!isNativeApp()) return;
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  const pending = await LocalNotifications.getPending();
  const ours = pending.notifications.filter((notification) => OUR_IDS(notification.id));
  if (ours.length) await LocalNotifications.cancel({ notifications: ours.map(({ id }) => ({ id })) });

  const settings = readSettings();
  if (!settings.enabled) return;
  const permission = await LocalNotifications.checkPermissions();
  if (permission.display !== "granted") return;

  await LocalNotifications.createChannel({ id: CHANNEL_ID, name: "Reminders", description: "Morning plan and evening check-in", importance: 3 });
  const plan = planReminders(settings, new Date(), readSnapshot());
  if (!plan.length) return;
  await LocalNotifications.schedule({
    notifications: plan.map((reminder) => ({
      id: reminder.id,
      title: reminder.title,
      body: reminder.body,
      schedule: { at: reminder.at, allowWhileIdle: true },
      // The app has no exact-alarm permission (removed in the manifest), so
      // ask for an inexact alarm. Otherwise the plugin opens Android's
      // "Alarms & reminders" screen on every schedule, where the switch
      // can't be turned on.
      isExactNotification: false,
      channelId: CHANNEL_ID,
      smallIcon: "ic_stat_reminder",
      extra: { url: reminder.url },
    })),
  });
}

/**
 * Mounted once in the signed-in layout: opens the page a tapped reminder
 * points to, makes Android's back button go back (or close the app on the
 * first page), and tops the week of reminders up when the app is reopened.
 */
export function NativeBridge() {
  const router = useRouter();
  useEffect(() => {
    if (!isNativeApp()) return;
    let cancelled = false;
    const removers: Array<() => Promise<void>> = [];
    (async () => {
      const [{ App }, { LocalNotifications }] = await Promise.all([import("@capacitor/app"), import("@capacitor/local-notifications")]);
      if (cancelled) return;
      const handles = await Promise.all([
        LocalNotifications.addListener("localNotificationActionPerformed", ({ notification }) => {
          const url = notification.extra?.url;
          if (typeof url === "string" && url.startsWith("/")) router.push(url);
        }),
        App.addListener("backButton", ({ canGoBack }) => {
          if (canGoBack) window.history.back();
          else void App.exitApp();
        }),
        App.addListener("appStateChange", ({ isActive }) => {
          if (isActive) void syncReminders().catch(() => {});
        }),
      ]);
      removers.push(...handles.map((handle) => () => handle.remove()));
    })().catch(() => {});
    void syncReminders().catch(() => {});
    return () => {
      cancelled = true;
      removers.forEach((remove) => void remove());
    };
  }, [router]);
  return null;
}

/** On Today: records today's progress so this evening's reminder says how many tasks are left. */
export function ReminderSync({ done, total }: { done: number; total: number }) {
  useEffect(() => {
    if (!isNativeApp()) return;
    try {
      const snapshot: TodaySnapshot = { date: localDate(new Date()), done, total };
      localStorage.setItem(TODAY_SNAPSHOT_KEY, JSON.stringify(snapshot));
    } catch {
      // Without storage the evening reminder falls back to its general wording.
    }
    void syncReminders().catch(() => {});
  }, [done, total]);
  return null;
}

/** True once mounted inside the Android app; false on the website and while rendering on the server. */
function useNativeApp(): boolean {
  const [native, setNative] = useState(false);
  useEffect(() => setNative(isNativeApp()), []);
  return native;
}

/** Renders `children` on the website and `native` in the app, e.g. for flows Google blocks inside apps. */
export function WebOnly({ children, native }: { children: React.ReactNode; native: React.ReactNode }) {
  return useNativeApp() ? <>{native}</> : <>{children}</>;
}

type PermissionState = "granted" | "denied" | "prompt" | "unknown";

/** Settings card, shown only in the Android app: turn reminders on and pick their times. */
export function ReminderSettingsCard() {
  const native = useNativeApp();
  const [settings, setSettings] = useState<ReminderSettings>(() => parseReminderSettings(null));
  const [permission, setPermission] = useState<PermissionState>("unknown");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!native) return;
    setSettings(readSettings());
    import("@capacitor/local-notifications")
      .then(({ LocalNotifications }) => LocalNotifications.checkPermissions())
      .then(({ display }) => setPermission(display === "granted" ? "granted" : display === "denied" ? "denied" : "prompt"))
      .catch(() => setPermission("unknown"));
  }, [native]);

  if (!native) return null;

  async function save(next: ReminderSettings) {
    let allowed = permission;
    if (next.enabled && permission !== "granted") {
      const { LocalNotifications } = await import("@capacitor/local-notifications");
      const { display } = await LocalNotifications.requestPermissions();
      allowed = display === "granted" ? "granted" : "denied";
      setPermission(allowed);
    }
    const stored = { ...next, enabled: next.enabled && allowed === "granted" };
    try {
      localStorage.setItem(REMINDER_SETTINGS_KEY, JSON.stringify(stored));
    } catch {
      // Storage unavailable: the choice lasts until the app closes.
    }
    setSettings(stored);
    setSaved(true);
    await syncReminders().catch(() => {});
  }

  return (
    <section aria-labelledby="reminders-title" className="card mt-6 p-5">
      <h2 id="reminders-title" className="text-lg font-semibold text-slate-900">Reminders</h2>
      <p className="mt-1 text-sm text-slate-600">
        A nudge to plan your morning and, in the evening, how many of today&apos;s tasks are left. They come from this phone, so they work offline too.
      </p>
      <label className="mt-4 flex items-center gap-3 text-sm font-medium text-slate-900">
        <input type="checkbox" className="h-4 w-4" checked={settings.enabled} onChange={(event) => void save({ ...settings, enabled: event.target.checked })} />
        Daily reminders
      </label>
      {permission === "denied" && (
        <p role="alert" className="mt-2 text-sm text-rose-700">
          Notifications are blocked for Assistant. Allow them in your phone&apos;s Settings → Apps → Assistant → Notifications, then turn reminders on here.
        </p>
      )}
      {settings.enabled && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <ReminderTime label="Morning: plan your day" value={settings.morning} fallback="08:00" onChange={(morning) => void save({ ...settings, morning })} />
          <ReminderTime label="Evening: tasks left" value={settings.evening} fallback="20:00" onChange={(evening) => void save({ ...settings, evening })} />
        </div>
      )}
      <p aria-live="polite" className="mt-3 text-xs text-slate-500">{saved ? "Saved. Reminders are scheduled for the next 7 days." : ""}</p>
    </section>
  );
}

function ReminderTime({ label, value, fallback, onChange }: { label: string; value: string | null; fallback: string; onChange: (value: string | null) => void }) {
  const id = label.toLowerCase().replace(/[^a-z]+/g, "-");
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <label className="flex items-center gap-2 text-sm font-medium text-slate-900">
        <input type="checkbox" className="h-4 w-4" checked={value !== null} onChange={(event) => onChange(event.target.checked ? fallback : null)} />
        {label}
      </label>
      {value !== null && (
        <>
          <label htmlFor={id} className="sr-only">{label} time</label>
          <input id={id} type="time" className="input mt-2" value={value} onChange={(event) => event.target.value && onChange(event.target.value)} />
        </>
      )}
    </div>
  );
}
