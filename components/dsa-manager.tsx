"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { accessibleEntries, addDays, DAILY_MINUTES, daysInclusive, defaultDeadline, DURATIONS, FIXED_SEED, leftOutMessage,
  LIST_CHOICES, LIST_NAMES, LIST_REASONS, type ListChoice, type SheetEntry, type SheetId } from "@/lib/dsa/plan-form";

type Session = { session_id: string; goal_id?: string; problem_id: string; title: string; date: string; kind: string; estimated_minutes: number; locked: boolean };
type Proposal = { proposal_id: string; confirmed: boolean; plan: { feasible: boolean; sessions: Session[]; pending_reviews: unknown[]; locked_budget_conflicts: unknown[]; duration_factor: number; base_plan: { uncovered_concepts: string[]; unscheduled_problem_ids: string[] }; source_sheet_scope?: { scope: string; skipped_not_found?: string[] } } };
type Progress = { attempt_count: number; unique_solved: number; independently_solved: number };
type Coverage = { reviewed_problems: number; proposed_problems: number; families: { id: string; label: string; reviewed_concepts: number; concepts: { id: string; status: string }[] }[]; gaps: { id: string; label: string; note: string }[] };
type Change = { change_id: string; action: "cancel" | "move"; confirmed: boolean; session: Session; replacement: Session | null; target_day_confirmed_minutes: number | null };

async function request(action: string, payload: unknown) {
  const response = await fetch("/api/dsa", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, payload }) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "DSA request failed.");
  return data;
}

export function DSAManager({ goalId, today, deadline, level }: { goalId: string; today: string; deadline: string | null; level: string }) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [concepts, setConcepts] = useState<{ id: string; label: string; family_label?: string }[]>([]);
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [upcoming, setUpcoming] = useState<Session[]>([]);
  const [change, setChange] = useState<Change | null>(null);
  const [choice, setChoice] = useState<ListChoice>("auto");
  const [entriesBySheet, setEntriesBySheet] = useState<Partial<Record<SheetId, SheetEntry[]>>>({});
  const [selection, setSelection] = useState<string[]>([]);
  const [endDate, setEndDate] = useState(() => defaultDeadline(today, deadline));
  const [daily, setDaily] = useState(60);
  const [plannedList, setPlannedList] = useState<SheetId | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const attemptId = useRef<string | null>(null);
  const attemptPayload = useRef<unknown>(null);

  const refresh = useCallback(async () => {
    const response = await fetch(`/api/dsa?goal=${encodeURIComponent(goalId)}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load DSA history.");
    setConfigured(data.configured);
    setProgress(data.history?.progress ?? null);
    setSessions((data.sessions?.sessions ?? []).filter((s: Session) => s.goal_id === goalId));
    setConcepts(data.concepts ?? []);
    setCoverage(data.coverage ?? null);
    setUpcoming(data.upcoming?.sessions ?? []);
  }, [goalId]);

  function previewChange(session: Session, kind: "cancel" | "move", newDate?: string) {
    run(async () => {
      if (kind === "move" && !newDate) throw new Error("Choose the new date first.");
      const result = await request("change_preview", { goal_id: goalId, session_id: session.session_id, change: kind,
        ...(kind === "move" ? { new_date: newDate } : {}) });
      setChange(result);
      setNotice("Nothing has changed yet. Review the change below and confirm it.");
    });
  }
  useEffect(() => { let active = true; refresh().catch(e => { if (active) setNotice(e.message); }); return () => { active = false; }; }, [refresh]);

  async function run(work: () => Promise<void>) {
    setBusy(true); setNotice("");
    try { await work(); } catch (error) { setNotice(error instanceof Error ? error.message : "Request failed."); }
    finally { setBusy(false); }
  }

  async function loadEntries(sheetId: SheetId): Promise<SheetEntry[]> {
    const cached = entriesBySheet[sheetId];
    if (cached) return cached;
    const response = await fetch(`/api/dsa?sheet=${encodeURIComponent(sheetId)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load the practice list.");
    setEntriesBySheet(current => ({ ...current, [sheetId]: data.entries }));
    return data.entries;
  }

  async function changeList(value: ListChoice) {
    setChoice(value); setSelection([]); setProposal(null);
    if (value !== "auto" && value !== "custom-leetcode-starter") await run(async () => { await loadEntries(value); });
  }

  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    run(async () => {
      const start = String(data.get("start")); const end = endDate;
      const days = daysInclusive(start, end);
      if (days < 1) throw new Error("The end date must be on or after the start date.");
      if (days > 366) throw new Error("Plans can cover at most a year. Choose an earlier end date.");
      const focus = String(data.get("focus")); const level = String(data.get("level"));
      const paid = data.has("paid"); const unknown = data.has("unknown");
      let sheetId: SheetId;
      let intro = "";
      if (choice === "auto") {
        const pick = await request("recommend", { focus, level, daily_minutes: daily, days });
        sheetId = pick.sheet_id;
        intro = `We picked ${LIST_NAMES[sheetId]} because ${LIST_REASONS[sheetId]}. `;
      } else sheetId = choice;
      let selected: string[] | undefined;
      let leftOut = "";
      if (sheetId !== "custom-leetcode-starter") {
        const all = await loadEntries(sheetId);
        const chosen = choice === sheetId && selection.length ? all.filter(e => selection.includes(e.entry_id)) : all;
        const access = accessibleEntries(chosen, { paid, unknown });
        if (!access.kept.length) throw new Error(`Every chosen problem needs LeetCode Premium or isn't confirmed free. ${leftOutMessage(access.leftOutPaid, access.leftOutUnknown)}`);
        if (access.kept.length < all.length) selected = access.kept;
        leftOut = leftOutMessage(access.leftOutPaid, access.leftOutUnknown);
      }
      const budgets = Array.from({ length: days }, (_, index) => ({ date: addDays(start, index), minutes: daily }));
      const result = await request("preview", { goal_id: goalId, sheet_id: sheetId, start_date: start, deadline: end, daily_budgets: budgets,
        revision_percent: Number(data.get("revision")), seed: FIXED_SEED, level, focus,
        default_estimated_minutes: Number(data.get("estimate")), include_paid: paid, include_unknown_access: unknown,
        target_concepts: data.getAll("concept"), ...(selected ? { selected_entry_ids: selected } : {}) });
      setProposal(result); setPlannedList(sheetId);
      setNotice(`${intro}Your plan is ready below. Check it before confirming.${leftOut ? ` ${leftOut}` : ""}`);
    });
  }

  function logAttempt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const session = sessions.find(s => s.session_id === data.get("session"));
    if (!session) return;
    if (!attemptPayload.current) {
      attemptId.current = crypto.randomUUID();
      attemptPayload.current = { attempt_id: attemptId.current, goal_id: goalId, problem_id: session.problem_id,
        session_id: session.session_id, attempt_date: today, outcome: String(data.get("outcome")), minutes: Number(data.get("minutes")),
        estimated_minutes: session.estimated_minutes, used_hint: data.has("hint"), used_editorial: data.has("editorial") };
    }
    run(async () => {
      await request("attempt", attemptPayload.current);
      attemptPayload.current = null; attemptId.current = null;
      setProposal(null);
      await refresh();
      setNotice("Attempt recorded. Generate a new proposal to update estimates and reviews.");
    });
  }

  if (configured === false) return <p role="status" className="card mt-6 p-6">The DSA service has not been connected yet. Your goals and daily planner still work.</p>;
  return <div className="mt-6 space-y-6">
    <p role="status" aria-live="polite" className="text-sm text-indigo-800">{notice || (configured === null ? "Loading DSA history…" : "DSA history is ready.")}</p>
    {progress && <div className="card p-4"><strong>{progress.unique_solved} unique problems solved</strong> · {progress.independently_solved} independently · {progress.attempt_count} attempts across your DSA goals.
      <p className="mt-1 text-sm text-slate-600">Task completion and study sessions do not add to these counts. Hints and editorials are recorded separately.</p></div>}
    <form onSubmit={preview} className="card space-y-5 p-5">
      <div>
        <h2 className="text-xl font-semibold">Build your study plan</h2>
        <p className="mt-1 text-sm text-slate-600">Answer five quick questions. You&apos;ll see the plan before anything is saved.</p>
      </div>
      <fieldset disabled={busy || !configured} className="grid gap-5 sm:grid-cols-2 disabled:opacity-60">
        <label>What are you preparing for?<select name="focus" className="input mt-1"><option value="interviews">Placements and interviews</option><option value="fundamentals">Learning the basics</option><option value="competitive_programming">Competitive programming</option></select></label>
        <label>Your level<select name="level" defaultValue={level} className="input mt-1"><option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="advanced">Advanced</option></select></label>
        <div className="sm:col-span-2">
          <span id="dsa-duration">How long do you have?</span>
          <div role="group" aria-labelledby="dsa-duration" className="mt-1 flex flex-wrap items-center gap-2">
            {DURATIONS.map(([label, length]) => { const value = addDays(today, length - 1);
              return <button key={label} type="button" aria-pressed={endDate === value} onClick={() => setEndDate(value)}
                className={endDate === value ? "btn-primary" : "btn-secondary"}>{label}</button>; })}
            <label className="flex items-center gap-2 text-sm">until<input aria-label="Plan end date" className="input w-auto" type="date" min={today} value={endDate} onChange={e => setEndDate(e.target.value)} required /></label>
          </div>
        </div>
        <div className="sm:col-span-2">
          <span id="dsa-daily">Time per day for DSA</span>
          <div role="group" aria-labelledby="dsa-daily" className="mt-1 flex flex-wrap items-center gap-2">
            {DAILY_MINUTES.map(minutes => <button key={minutes} type="button" aria-pressed={daily === minutes} onClick={() => setDaily(minutes)}
              className={daily === minutes ? "btn-primary" : "btn-secondary"}>{minutes < 60 ? `${minutes} min` : `${minutes / 60} hr${minutes > 60 ? "s" : ""}`}</button>)}
            <label className="flex items-center gap-2 text-sm">or<input aria-label="Minutes per day" className="input w-24" type="number" min="1" max="1440" value={daily} onChange={e => setDaily(Number(e.target.value))} required /> min</label>
          </div>
        </div>
        <label className="sm:col-span-2">Practice list<select className="input mt-1" value={choice} onChange={e => changeList(e.target.value as ListChoice)}>{LIST_CHOICES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
          <span className="mt-1 block text-sm text-slate-600">{choice === "auto" ? "We'll choose a list from your answers and tell you why." : choice === "custom-leetcode-starter" ? "Pick the topics you want below, or leave them all unticked for every topic." : "Problems are planned in the list's own order."}</span></label>
        {choice === "custom-leetcode-starter" && <details className="sm:col-span-2" open><summary className="cursor-pointer font-medium">Topics ({concepts.length} available)</summary>
          <div className="mt-2 grid max-h-56 gap-2 overflow-auto sm:grid-cols-2">{concepts.map(c => <label className="text-sm" key={c.id}><input name="concept" type="checkbox" value={c.id} /> {c.label}{c.family_label && <span className="text-slate-500"> — {c.family_label}</span>}</label>)}</div>
          {coverage && <details className="mt-3 text-sm"><summary className="cursor-pointer">What is not covered yet</summary>
            <ul className="mt-1 list-disc pl-5">{coverage.families.filter(f => f.reviewed_concepts < f.concepts.length).map(f => <li key={f.id}>{f.label}: {f.concepts.length - f.reviewed_concepts} topic(s) not ready yet</li>)}
              {coverage.gaps.map(g => <li key={g.id}>{g.label}: {g.note}</li>)}</ul>
          </details>}
        </details>}
        <details className="sm:col-span-2 rounded border border-slate-200 p-3 dark:border-slate-700"><summary className="cursor-pointer font-medium">More options</summary>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label>Start date<input name="start" className="input mt-1" type="date" min={today} defaultValue={today} required /></label>
            <label>Minutes per new problem (first guess)<input name="estimate" className="input mt-1" type="number" min="1" max="1440" defaultValue="45" required />
              <span className="mt-1 block text-xs text-slate-600">The plan adjusts as you log how long problems really take.</span></label>
            <label>Share of time kept for revision (%)<input name="revision" className="input mt-1" type="number" min="0" max="50" defaultValue="20" required /></label>
            <div className="space-y-2 text-sm">
              <label className="block"><input type="checkbox" name="paid" /> I have LeetCode Premium</label>
              <label className="block"><input type="checkbox" name="unknown" /> Include problems we couldn&apos;t confirm are free</label>
            </div>
            {choice !== "auto" && choice !== "custom-leetcode-starter" && <details className="sm:col-span-2"><summary className="cursor-pointer">Only plan some problems from this list ({selection.length || "all"} chosen)</summary>
              <div className="mt-2 max-h-64 space-y-2 overflow-auto">{(entriesBySheet[choice] ?? []).map(e => <label className="block text-sm" key={e.entry_id}><input type="checkbox" checked={selection.includes(e.entry_id)} onChange={event => setSelection(current => event.target.checked ? [...current, e.entry_id] : current.filter(id => id !== e.entry_id))} /> {e.title} <span className="text-slate-500">— {e.group}{e.paid_only ? " · Premium" : ""}</span></label>)}</div>
            </details>}
          </div>
        </details>
        <button className="btn-primary sm:col-span-2 sm:justify-self-start" type="submit">{busy ? "Working…" : "Show my plan"}</button>
      </fieldset>
    </form>
    {proposal && <section className="card space-y-3 p-5" aria-labelledby="dsa-preview"><h2 id="dsa-preview" className="text-xl font-semibold">Your study plan{plannedList ? ` · ${LIST_NAMES[plannedList]}` : ""}</h2>
      <p>{proposal.plan.feasible ? "The selected scope fits the supplied estimates." : "Some work does not fit. Increase time, extend the deadline, or explicitly reduce scope."}</p>
      <p className="text-sm text-slate-600">{proposal.plan.pending_reviews.length} pending reviews · {proposal.plan.base_plan.uncovered_concepts.length} uncovered concepts · {proposal.plan.base_plan.unscheduled_problem_ids.length} unscheduled problems · duration adjustment {proposal.plan.duration_factor.toFixed(2)}×.</p>
      {proposal.plan.source_sheet_scope && <p className="text-sm">Scope: {proposal.plan.source_sheet_scope.scope === "explicit_subset" ? "your selected subset" : "unique practice problems"}. Lessons and contests are not included.{proposal.plan.source_sheet_scope.skipped_not_found?.length ? ` ${proposal.plan.source_sheet_scope.skipped_not_found.length} problem${proposal.plan.source_sheet_scope.skipped_not_found.length === 1 ? " was" : "s were"} left out because ${proposal.plan.source_sheet_scope.skipped_not_found.length === 1 ? "its link no longer exists" : "their links no longer exist"}.` : ""}</p>}
      {!!proposal.plan.locked_budget_conflicts.length && <p role="alert" className="text-rose-700">Confirmed work exceeds the new budget on some dates. Increase those budgets before confirming.</p>}
      <div className="max-h-80 overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>Date</th><th>Practice</th><th>Minutes</th></tr></thead><tbody>{proposal.plan.sessions.map(s => <tr className="border-t" key={s.session_id}><td className="py-2">{s.date}</td><td>{s.title} ({s.kind}{s.locked ? ", confirmed" : ""})</td><td>{s.estimated_minutes}</td></tr>)}</tbody></table></div>
      <button type="button" className="btn-primary" disabled={busy || proposal.confirmed || !!proposal.plan.locked_budget_conflicts.length} onClick={() => run(async () => {
        const result = await request("confirm", { goal_id: goalId, proposal_id: proposal.proposal_id }); setProposal(result); await refresh(); setNotice("Study plan confirmed. Today's work is available in Today. Generate your daily plan there to place it around other commitments.");
      })}>{proposal.confirmed ? "Confirmed" : "Confirm this study scope"}</button>
    </section>}
    <section className="card space-y-3 p-5" aria-labelledby="dsa-upcoming"><h2 id="dsa-upcoming" className="text-xl font-semibold">Change confirmed sessions</h2>
      <p className="text-sm text-slate-600">Cancel or move one confirmed session at a time. You see the change before it is saved. Sessions with a recorded attempt keep their history and cannot be changed, and calendar events are never edited.</p>
      {!upcoming.length ? <p>No confirmed sessions from today onward for this goal.</p> : <ul className="max-h-80 divide-y overflow-auto">{upcoming.map(s => <li key={s.session_id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
        <span className="min-w-40 flex-1">{s.date} · {s.title} ({s.kind}, {s.estimated_minutes} min)</span>
        <input aria-label={`New date for ${s.title}`} type="date" min={today} className="input w-auto" id={`move-${s.session_id}`} />
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => previewChange(s, "move", (document.getElementById(`move-${s.session_id}`) as HTMLInputElement | null)?.value)}>Preview move</button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => previewChange(s, "cancel")}>Preview cancel</button>
      </li>)}</ul>}
      {change && <div role="region" aria-label="Session change preview" className="rounded border border-indigo-200 bg-indigo-50 p-3 text-sm">
        <p>{change.action === "cancel"
          ? `Cancel ${change.session.title} on ${change.session.date}. It may be proposed again the next time you replan.`
          : `Move ${change.session.title} from ${change.session.date} to ${change.replacement?.date}. ${change.target_day_confirmed_minutes ?? 0} minutes are already confirmed that day.`}</p>
        <p className="mt-1 text-slate-600">If this session is already in Today, that task is marked skipped and kept.</p>
        <div className="mt-2 flex gap-2">
          <button type="button" className="btn-primary" disabled={busy || change.confirmed} onClick={() => run(async () => {
            const result = await request("change_confirm", { goal_id: goalId, session_id: change.session.session_id, change_id: change.change_id });
            setChange(result); setProposal(null); await refresh(); setNotice(change.action === "cancel" ? "Session cancelled." : "Session moved.");
          })}>{change.confirmed ? "Saved" : "Confirm this change"}</button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => { setChange(null); setNotice("Change discarded. Nothing was saved."); }}>{change.confirmed ? "Close" : "Discard"}</button>
        </div>
      </div>}
    </section>
    <section className="card space-y-3 p-5"><h2 className="text-xl font-semibold">Today’s practice and attempts</h2>
      {!sessions.length ? <p>No confirmed study sessions for this goal today.</p> : <form onSubmit={logAttempt} className="space-y-3">
        <label className="block">Session<select name="session" className="input mt-1" required>{sessions.map(s => <option key={s.session_id} value={s.session_id}>{s.title} ({s.kind})</option>)}</select></label>
        <div className="grid gap-3 sm:grid-cols-2"><label>Outcome<select name="outcome" className="input mt-1"><option value="solved">Solved</option><option value="failed">Attempted, not solved</option><option value="skipped">Skipped</option></select></label>
          <label>Actual minutes<input name="minutes" className="input mt-1" type="number" min="0" max="1440" defaultValue="25" required /></label></div>
        <div className="flex gap-4"><label><input type="checkbox" name="hint" /> Used hints</label><label><input type="checkbox" name="editorial" /> Read the editorial</label></div>
        <button className="btn-primary" disabled={busy}>Save attempt / retry save</button>
        <button type="button" className="ml-3 btn-secondary" disabled={busy} onClick={() => { attemptId.current = null; attemptPayload.current = null; setNotice("Ready for a separate new attempt."); }}>Start a separate attempt</button>
      </form>}
      <button type="button" disabled={busy || !configured} className="btn-secondary" onClick={() => run(async () => { await request("sync", {}); await refresh(); setNotice("Today's confirmed sessions have been synced to Today."); })}>Sync confirmed work to Today</button>
    </section>
  </div>;
}
