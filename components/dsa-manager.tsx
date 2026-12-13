"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

type Session = { session_id: string; goal_id?: string; problem_id: string; title: string; date: string; kind: string; estimated_minutes: number; locked: boolean };
type Proposal = { proposal_id: string; confirmed: boolean; plan: { feasible: boolean; sessions: Session[]; pending_reviews: unknown[]; locked_budget_conflicts: unknown[]; duration_factor: number; base_plan: { uncovered_concepts: string[]; unscheduled_problem_ids: string[] }; source_sheet_scope?: { scope: string; skipped_not_found?: string[] } } };
type Progress = { attempt_count: number; unique_solved: number; independently_solved: number };
type Entry = { entry_id: string; title: string; group: string };
type Coverage = { reviewed_problems: number; proposed_problems: number; families: { id: string; label: string; reviewed_concepts: number; concepts: { id: string; status: string }[] }[]; gaps: { id: string; label: string; note: string }[] };
type Change = { change_id: string; action: "cancel" | "move"; confirmed: boolean; session: Session; replacement: Session | null; target_day_confirmed_minutes: number | null };
const SHEETS = [
  ["custom-leetcode-starter", "Custom concept coverage"], ["striver-a2z", "Striver A2Z"],
  ["love-babbar-450", "Love Babbar community snapshot (448 entries)"], ["competitive-programming-roadmap", "Competitive programming roadmap"],
];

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
  const [sheet, setSheet] = useState("custom-leetcode-starter");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selection, setSelection] = useState<string[]>([]);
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

  async function changeSheet(value: string) {
    setSheet(value); setSelection([]); setEntries([]); setProposal(null);
    if (value !== "custom-leetcode-starter") await run(async () => {
      const response = await fetch(`/api/dsa?sheet=${encodeURIComponent(value)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load the sheet.");
      setEntries(data.entries);
    });
  }

  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    run(async () => {
      const start = String(data.get("start")); const end = String(data.get("end"));
      const days = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
      if (days < 1 || days > 366) throw new Error("Choose between 1 and 366 days.");
      const daily = Number(data.get("daily"));
      const budgets = Array.from({ length: days }, (_, index) => ({ date: new Date(Date.parse(`${start}T00:00:00Z`) + index * 86400000).toISOString().slice(0, 10), minutes: daily }));
      const result = await request("preview", { goal_id: goalId, sheet_id: sheet, start_date: start, deadline: end, daily_budgets: budgets,
        revision_percent: Number(data.get("revision")), seed: Number(data.get("seed")), level: String(data.get("level")), focus: String(data.get("focus")),
        default_estimated_minutes: Number(data.get("estimate")), include_paid: data.has("paid"), include_unknown_access: data.has("unknown"),
        target_concepts: data.getAll("concept"), ...(selection.length ? { selected_entry_ids: selection } : {}) });
      setProposal(result);
      setNotice("Draft ready. Review its scope and daily workload before confirming.");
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
    <form onSubmit={preview} className="card space-y-4 p-5">
      <h2 className="text-xl font-semibold">Build or adapt your study plan</h2>
      <p className="text-sm text-slate-600">Enter time allocated specifically to DSA after classes and other goals. Confirmed sessions stay fixed; missed, unfinished practice can be proposed again. Reviews get priority within this budget.</p>
      <fieldset disabled={busy || !configured} className="grid gap-4 sm:grid-cols-2 disabled:opacity-60">
        <label>Preparation goal<select name="focus" className="input mt-1"><option value="interviews">Interviews and placements</option><option value="fundamentals">Learn fundamentals</option><option value="competitive_programming">Competitive programming</option></select></label>
        <label>Level<select name="level" defaultValue={level} className="input mt-1"><option>beginner</option><option>intermediate</option><option>advanced</option></select></label>
        <label>Start date<input name="start" className="input mt-1" type="date" min={today} defaultValue={today} required /></label>
        <label>Deadline<input name="end" className="input mt-1" type="date" min={today} defaultValue={deadline && deadline >= today ? deadline : today} required /></label>
        <label>DSA minutes per day<input name="daily" className="input mt-1" type="number" min="1" max="1440" defaultValue="60" required /></label>
        <label>Review allocation target (%)<input name="revision" className="input mt-1" type="number" min="0" max="50" defaultValue="20" required /></label>
        <label>Starting estimate per sheet problem (minutes)<input name="estimate" className="input mt-1" type="number" min="1" max="1440" defaultValue="45" required /></label>
        <label>Selection seed<input name="seed" className="input mt-1" type="number" min="0" max="2147483647" defaultValue="42" required /></label>
        <label className="sm:col-span-2">Preparation sheet<select className="input mt-1" value={sheet} onChange={e => changeSheet(e.target.value)}>{SHEETS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <div className="flex flex-wrap gap-4 text-sm sm:col-span-2">
          <label><input type="checkbox" name="paid" /> I can access premium problems</label>
          <label><input type="checkbox" name="unknown" /> Include source links whose access has not been verified</label>
        </div>
        {sheet === "custom-leetcode-starter" ? <details className="sm:col-span-2"><summary className="cursor-pointer font-medium">Choose concepts ({concepts.length} supported patterns)</summary>
          <p className="my-2 text-sm text-slate-600">Select a subset, or leave unchecked to request all supported patterns. Only reviewed problem mappings are planned; this catalogue does not yet cover every DSA concept.</p>
          <div className="grid max-h-56 gap-2 overflow-auto sm:grid-cols-2">{concepts.map(c => <label className="text-sm" key={c.id}><input name="concept" type="checkbox" value={c.id} /> {c.label}{c.family_label && <span className="text-slate-500"> — {c.family_label}</span>}</label>)}</div>
          {coverage && <details className="mt-3 text-sm"><summary className="cursor-pointer">What is not covered yet</summary>
            <p className="mt-1 text-slate-600">{coverage.reviewed_problems} reviewed problems are planned. {coverage.proposed_problems} more are waiting for review and are not used.</p>
            <ul className="mt-1 list-disc pl-5">{coverage.families.filter(f => f.reviewed_concepts < f.concepts.length).map(f => <li key={f.id}>{f.label}: {f.concepts.length - f.reviewed_concepts} concept(s) waiting for review</li>)}
              {coverage.gaps.map(g => <li key={g.id}>{g.label}: {g.note}</li>)}</ul>
          </details>}
        </details> : <details className="sm:col-span-2"><summary className="cursor-pointer font-medium">Choose a sheet subset ({selection.length || "all"} practice entries)</summary>
          <p className="my-2 text-sm text-slate-600">The source order is preserved. Lessons and contests are retained in the dataset but are not scheduled here.</p>
          <div className="max-h-64 space-y-2 overflow-auto">{entries.map(e => <label className="block text-sm" key={e.entry_id}><input type="checkbox" checked={selection.includes(e.entry_id)} onChange={event => setSelection(current => event.target.checked ? [...current, e.entry_id] : current.filter(id => id !== e.entry_id))} /> {e.title} <span className="text-slate-500">— {e.group}</span></label>)}</div>
        </details>}
        <button type="button" className="btn-secondary" onClick={event => {
          const data = new FormData(event.currentTarget.form!);
          const days = Math.max(1, Math.round((Date.parse(String(data.get("end"))) - Date.parse(String(data.get("start")))) / 86400000) + 1);
          run(async () => { const result = await request("recommend", { focus: data.get("focus"), level: data.get("level"), daily_minutes: Number(data.get("daily")), days }); setNotice(`${SHEETS.find(([id]) => id === result.sheet_id)?.[1]}: ${result.reason} Choose it above if you want to use it.`); });
        }}>Recommend a sheet</button>
        <button className="btn-primary" type="submit">{busy ? "Working…" : "Preview updated plan"}</button>
      </fieldset>
    </form>
    {proposal && <section className="card space-y-3 p-5" aria-labelledby="dsa-preview"><h2 id="dsa-preview" className="text-xl font-semibold">Study proposal</h2>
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
