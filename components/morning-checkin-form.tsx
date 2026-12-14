import { saveMorningCheckin } from "@/lib/checkins/actions";
import { generateDraftPlan } from "@/lib/plans/actions";
import { ActionForm } from "@/components/action-form";
import { ActionSubmitButton } from "@/components/action-submit-button";
import { AVAILABLE_MINUTE_OPTIONS, EVENT_TITLE_MAX_LENGTH, NOTES_MAX_LENGTH, formatMinutes } from "@/lib/checkins/morning";
import type { Checkin, EnergyLevel } from "@/lib/types";

const ENERGY_OPTIONS: Array<{ value: EnergyLevel; label: string; hint: string }> = [
  { value: "low", label: "Low", hint: "Lighter plan" },
  { value: "medium", label: "Medium", hint: "Normal plan" },
  { value: "high", label: "High", hint: "Bring it on" },
];

const CHIP_CLASS =
  "flex cursor-pointer items-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-50 has-[:checked]:text-indigo-700 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-400";

/** "3 h free · low energy", for the collapsed card and the schedule card. */
export function morningSummary(checkin: Checkin): string {
  return [
    checkin.available_minutes != null ? `${formatMinutes(checkin.available_minutes)} free` : null,
    checkin.energy_level ? `${checkin.energy_level} energy` : null,
  ].filter(Boolean).join(" · ");
}

/**
 * Today starts here: free time, energy and anything special, then the plan is
 * generated from them. Once saved it collapses to a summary that can be edited,
 * which regenerates the draft.
 */
export function MorningCheckinForm({ existingCheckin, hasPlan }: { existingCheckin: Checkin | null; hasPlan: boolean }) {
  const done = existingCheckin !== null;
  const minuteOptions: number[] = [...AVAILABLE_MINUTE_OPTIONS];
  if (existingCheckin?.available_minutes != null && !minuteOptions.includes(existingCheckin.available_minutes)) {
    minuteOptions.push(existingCheckin.available_minutes);
    minuteOptions.sort((a, b) => a - b);
  }

  return (
    // Tapping the summary before hydration toggles `open` natively; that state belongs to the browser.
    <details className="mt-6 card p-5" open={!done} suppressHydrationWarning>
      <summary className="cursor-pointer text-lg font-semibold text-slate-900">
        How&apos;s today?
        {done && <span className="ml-2 text-sm font-normal text-slate-500">{morningSummary(existingCheckin)} · change</span>}
      </summary>

      <ActionForm action={saveMorningCheckin} resetOnSuccess={false} className="mt-4 flex flex-wrap items-end gap-4">
        <label className="block text-sm text-slate-700" htmlFor="morning-minutes">
          Free time
          <select className="input mt-1 w-32" id="morning-minutes" name="available_minutes" required defaultValue={existingCheckin?.available_minutes ?? ""}>
            <option value="" disabled>Choose…</option>
            {minuteOptions.map((minutes) => (
              <option key={minutes} value={minutes}>{formatMinutes(minutes)}</option>
            ))}
          </select>
        </label>

        <fieldset>
          <legend className="text-sm text-slate-700">Energy</legend>
          <div className="mt-1 flex gap-2">
            {ENERGY_OPTIONS.map((option) => (
              <label key={option.value} className={CHIP_CLASS}>
                <input type="radio" name="energy_level" value={option.value} required defaultChecked={existingCheckin?.energy_level === option.value} className="sr-only" />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>

        <ActionSubmitButton pendingLabel="Planning…" className="btn-primary">
          {done ? "Update plan" : "Plan my day"}
        </ActionSubmitButton>

        <details className="w-full" suppressHydrationWarning>
          <summary className="cursor-pointer text-sm text-slate-500">Add a note or a fixed event</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <label className="block text-sm text-slate-700 sm:col-span-3" htmlFor="morning-notes">
              Note
              <input className="input mt-1" id="morning-notes" name="notes" maxLength={NOTES_MAX_LENGTH} defaultValue={existingCheckin?.notes ?? ""} placeholder="Exam prep, travelling home…" />
            </label>
            <label className="block text-sm text-slate-700" htmlFor="morning-event-title">
              Event
              <input className="input mt-1" id="morning-event-title" name="event_title" maxLength={EVENT_TITLE_MAX_LENGTH} placeholder="Maths exam" />
            </label>
            <label className="block text-sm text-slate-700" htmlFor="morning-event-start">
              From
              <input className="input mt-1" id="morning-event-start" name="event_start" type="time" />
            </label>
            <label className="block text-sm text-slate-700" htmlFor="morning-event-end">
              Until
              <input className="input mt-1" id="morning-event-end" name="event_end" type="time" />
            </label>
          </div>
        </details>
      </ActionForm>

      {!done && !hasPlan && (
        <ActionForm action={generateDraftPlan} resetOnSuccess={false} className="mt-3">
          <ActionSubmitButton pendingLabel="Planning…" className="text-sm text-slate-500 underline hover:text-slate-900">
            Skip and plan anyway
          </ActionSubmitButton>
        </ActionForm>
      )}
    </details>
  );
}
