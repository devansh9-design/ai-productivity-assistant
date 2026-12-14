/**
 * End-to-end check of the DSA flow through the app's /api/dsa route against a
 * real scheduler service. Supabase is an in-memory stand-in that keeps each
 * student to their own rows, as RLS does. Skipped unless DSA_E2E_URL is set:
 *
 *   services/dsa-scheduler: DSA_API_KEY=<32+ chars> uvicorn dsa_scheduler.api:app --port 8001
 *   DSA_E2E_URL=http://127.0.0.1:8001 DSA_API_KEY=<same> npx vitest run app/api/dsa
 *
 * Use a throwaway DSA_DB_PATH for the service: the test writes attempts.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getTodayISODate } from "@/lib/tasks/timezone";

const TIMEZONE = "Asia/Kolkata";
const ORIGIN = "https://planner.example";

type Row = Record<string, unknown>;
const db: { goals: Row[]; tasks: Row[]; profiles: Row[] } = { goals: [], tasks: [], profiles: [] };
const state = { userId: "", failTaskUpdate: false };

/** Just enough of the Supabase query builder for the DSA route, scoped like RLS. */
function table(name: "goals" | "tasks" | "profiles") {
  const filters: Array<[string, unknown]> = [];
  let patch: Row | null = null;
  const visible = () => db[name].filter((row) => row.user_id === state.userId && filters.every(([k, v]) => row[k] === v));
  const builder = {
    select: () => builder,
    eq: (key: string, value: unknown) => { filters.push([key, value]); return builder; },
    maybeSingle: async () => ({ data: visible()[0] ?? null, error: null }),
    update: (values: Row) => { patch = values; return builder; },
    upsert: async (rows: Row[], options: { ignoreDuplicates?: boolean }) => {
      for (const row of rows) {
        if (row.user_id !== state.userId) return { error: { message: "RLS: not your row" } };
        const existing = db.tasks.find((task) => task.id === row.id);
        if (existing && !options.ignoreDuplicates) Object.assign(existing, row);
        if (!existing) db.tasks.push({ ...row });
      }
      return { error: null };
    },
    then: (resolve: (value: unknown) => unknown) => {
      if (patch) {
        if (name === "tasks" && state.failTaskUpdate) return resolve({ error: { message: "network down" } });
        for (const row of visible()) Object.assign(row, patch);
        return resolve({ error: null });
      }
      return resolve({ data: visible(), error: null });
    },
  };
  return builder;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.userId ? { id: state.userId } : null } }) },
    from: (name: "goals" | "tasks" | "profiles") => table(name),
  }),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: TIMEZONE }) }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const url = process.env.DSA_E2E_URL;

describe.skipIf(!url)("DSA planner end to end", () => {
  const today = getTodayISODate(TIMEZONE);
  const inDays = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const alice = { id: randomUUID(), goal: randomUUID() };
  const bob = { id: randomUUID(), goal: randomUUID() };
  let route: typeof import("./route");

  beforeAll(async () => {
    vi.stubEnv("DSA_SERVICE_URL", url!);
    db.goals.push({ id: alice.goal, user_id: alice.id, status: "active" }, { id: bob.goal, user_id: bob.id, status: "active" });
    db.profiles.push({ id: alice.id, user_id: alice.id, dsa_enabled: true }, { id: bob.id, user_id: bob.id, dsa_enabled: true });
    route = await import("./route");
  });

  const as = (student: { id: string }) => { state.userId = student.id; };
  async function get(query = "") {
    const response = await route.GET(new NextRequest(`${ORIGIN}/api/dsa${query}`));
    return { status: response.status, body: await response.json() };
  }
  async function post(action: string, payload: Row, origin = ORIGIN) {
    const response = await route.POST(new NextRequest(`${ORIGIN}/api/dsa`, {
      method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ action, payload }),
    }));
    return { status: response.status, body: await response.json() };
  }
  const plan = (goal: string) => ({
    goal_id: goal, sheet_id: "custom-leetcode-starter", start_date: today, deadline: inDays(6),
    daily_budgets: Array.from({ length: 7 }, (_, i) => ({ date: inDays(i), minutes: 60 })),
    revision_percent: 20, seed: 42, level: "beginner", focus: "interviews", default_estimated_minutes: 45,
    include_paid: false, include_unknown_access: false, target_concepts: [],
  });
  const tasksOf = (student: { id: string }) => db.tasks.filter((task) => task.user_id === student.id);

  it("starts empty and recommends a sheet without choosing it", async () => {
    as(alice);
    const loaded = await get();
    expect(loaded.status).toBe(200);
    expect(loaded.body.configured).toBe(true);
    expect(loaded.body.history.progress).toMatchObject({ attempt_count: 0, unique_solved: 0 });
    const recommended = await post("recommend", { focus: "interviews", level: "beginner", daily_minutes: 60, days: 7 });
    expect(recommended.status).toBe(200);
    expect(recommended.body.automatic_substitution).toBe(false);
  });

  it("previews, confirms and puts today's sessions in Today exactly once", async () => {
    as(alice);
    const preview = await post("preview", plan(alice.goal));
    expect(preview.status).toBe(200);
    expect(preview.body.confirmed).toBe(false);
    const sessionsToday = preview.body.plan.sessions.filter((s: Row) => s.date === today);
    expect(sessionsToday.length).toBeGreaterThan(0);
    // Nothing becomes a task before confirmation.
    expect(tasksOf(alice)).toHaveLength(0);

    const confirmed = await post("confirm", { goal_id: alice.goal, proposal_id: preview.body.proposal_id });
    expect(confirmed.status).toBe(200);
    expect(tasksOf(alice).map((t) => t.id).sort()).toEqual(sessionsToday.map((s: Row) => s.session_id).sort());
    expect(tasksOf(alice).every((t) => t.category === "dsa" && t.due_date === today && t.goal_id === alice.goal)).toBe(true);

    // Confirming again and syncing again create no duplicates.
    expect((await post("confirm", { goal_id: alice.goal, proposal_id: preview.body.proposal_id })).status).toBe(200);
    expect((await post("sync", {})).status).toBe(200);
    expect(tasksOf(alice)).toHaveLength(sessionsToday.length);
  });

  it("keeps each student to their own goals, sessions and history", async () => {
    as(bob);
    expect((await post("preview", plan(alice.goal))).status).toBe(404);
    const loaded = await get();
    expect(loaded.body.sessions.sessions).toEqual([]);
    expect(loaded.body.history.progress.attempt_count).toBe(0);
    expect((await post("sync", {})).status).toBe(200);
    expect(tasksOf(bob)).toHaveLength(0);
    // A request from another site is refused before anything else.
    expect((await post("sync", {}, "https://evil.example")).status).toBe(403);
  });

  it("records an attempt, retries safely after a partial failure, and counts it once", async () => {
    as(alice);
    const { body } = await get();
    const session = body.sessions.sessions.find((s: Row) => s.goal_id === alice.goal);
    const attempt = {
      attempt_id: randomUUID(), goal_id: alice.goal, problem_id: session.problem_id, session_id: session.session_id,
      attempt_date: today, outcome: "solved", minutes: 30, estimated_minutes: session.estimated_minutes, used_hint: false, used_editorial: false,
    };

    // The attempt saves in the service, then the task update fails: the student sees an error.
    state.failTaskUpdate = true;
    const failed = await post("attempt", attempt);
    expect(failed.status).toBe(503);
    expect(failed.body.error).toContain("Retry with the same attempt ID");
    expect(db.tasks.find((t) => t.id === session.session_id)?.status).toBe("todo");

    // Retrying the same attempt finishes the task and does not double count.
    state.failTaskUpdate = false;
    expect((await post("attempt", attempt)).status).toBe(200);
    expect(db.tasks.find((t) => t.id === session.session_id)).toMatchObject({ status: "completed", actual_minutes: 30 });
    const after = await get();
    expect(after.body.history.progress).toMatchObject({ attempt_count: 1, unique_solved: 1, independently_solved: 1 });

    // The same attempt id with different data is a conflict, not a second attempt.
    expect((await post("attempt", { ...attempt, minutes: 45 })).status).toBe(409);
  });

  it("replans after an attempt: a stale draft is refused, a fresh one keeps confirmed work", async () => {
    as(alice);
    const stale = await post("preview", plan(alice.goal));
    expect(stale.status).toBe(200);
    // Another attempt (practising a solved problem again, outside any session)
    // changes the history after this preview.
    const { body } = await get();
    const solved: string = body.history.progress.solved_problem_ids[0];
    expect((await post("attempt", {
      attempt_id: randomUUID(), goal_id: alice.goal, problem_id: solved,
      attempt_date: today, outcome: "failed", minutes: 20, estimated_minutes: 30, used_hint: true, used_editorial: false,
    })).status).toBe(200);
    const refused = await post("confirm", { goal_id: alice.goal, proposal_id: stale.body.proposal_id });
    expect(refused.status).toBe(409);
    const fresh = await post("preview", plan(alice.goal));
    expect(fresh.status).toBe(200);
    expect(fresh.body.plan.sessions.some((s: Row) => s.locked)).toBe(true);
    expect((await post("confirm", { goal_id: alice.goal, proposal_id: fresh.body.proposal_id })).status).toBe(200);
  });

  it("moves then cancels a confirmed session after a preview, keeping Today's task honest", async () => {
    as(bob);
    const preview = await post("preview", { ...plan(bob.goal), target_concepts: ["hash_complement_lookup"] });
    expect(preview.status).toBe(200);
    expect((await post("confirm", { goal_id: bob.goal, proposal_id: preview.body.proposal_id })).status).toBe(200);
    const [task] = tasksOf(bob);
    expect(task).toMatchObject({ status: "todo", due_date: today });
    const loaded = await get(`?goal=${bob.goal}`);
    expect(loaded.body.coverage.reviewed_problems).toBeGreaterThan(0);
    expect(loaded.body.upcoming.sessions.map((s: Row) => s.session_id)).toContain(task.id);

    // A preview changes nothing.
    const move = await post("change_preview", { goal_id: bob.goal, session_id: task.id, change: "move", new_date: inDays(2) });
    expect(move.status).toBe(200);
    expect(move.body.confirmed).toBe(false);
    expect(tasksOf(bob)[0].status).toBe("todo");
    expect((await get()).body.sessions.sessions.map((s: Row) => s.session_id)).toContain(task.id);

    // A change id cannot be confirmed against a different session.
    expect((await post("change_confirm", { goal_id: bob.goal, session_id: randomUUID(), change_id: move.body.change_id })).status).toBe(404);

    const moved = await post("change_confirm", { goal_id: bob.goal, session_id: task.id, change_id: move.body.change_id });
    expect(moved.status).toBe(200);
    expect(tasksOf(bob)).toHaveLength(1);
    expect(tasksOf(bob)[0]).toMatchObject({ status: "skipped", status_reason: `DSA session moved to ${inDays(2)}` });
    // Retrying the same confirmation is safe.
    expect((await post("change_confirm", { goal_id: bob.goal, session_id: task.id, change_id: move.body.change_id })).status).toBe(200);
    const upcoming = (await get(`?goal=${bob.goal}`)).body.upcoming.sessions;
    expect(upcoming.map((s: Row) => [s.date, s.moved_from_session_id])).toEqual([[inDays(2), task.id]]);

    const cancel = await post("change_preview", { goal_id: bob.goal, session_id: upcoming[0].session_id, change: "cancel" });
    expect(cancel.status).toBe(200);
    expect((await post("change_confirm", { goal_id: bob.goal, session_id: upcoming[0].session_id, change_id: cancel.body.change_id })).status).toBe(200);
    expect((await get(`?goal=${bob.goal}`)).body.upcoming.sessions).toEqual([]);
  });

  it("refuses to change a session whose task is already completed, and keeps others out", async () => {
    as(alice);
    const done = db.tasks.find((t) => t.user_id === alice.id && t.status === "completed")!;
    const refused = await post("change_preview", { goal_id: alice.goal, session_id: done.id, change: "cancel" });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain("history is kept");
    as(bob);
    expect((await post("change_preview", { goal_id: alice.goal, session_id: done.id, change: "cancel" })).status).toBe(404);
    expect((await get(`?goal=not-a-uuid`)).status).toBe(422);
  });

  it("asks for sign-in when nobody is signed in", async () => {
    state.userId = "";
    expect((await get()).status).toBe(401);
  });
});
