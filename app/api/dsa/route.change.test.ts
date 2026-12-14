import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const ORIGIN = "https://planner.example";
type Row = Record<string, unknown>;
const state = { tasks: [] as Row[], failUpdate: false, updates: [] as Array<{ values: Row; filters: Row }> };
const userId = randomUUID();
const goalId = randomUUID();

function tasksTable() {
  const filters: Row = {};
  let patch: Row | null = null;
  const visible = () => state.tasks.filter((t) => Object.entries(filters).every(([k, v]) => t[k] === v));
  const builder = {
    select: () => builder,
    eq: (key: string, value: unknown) => { filters[key] = value; return builder; },
    maybeSingle: async () => ({ data: visible()[0] ?? null, error: null }),
    update: (values: Row) => { patch = values; return builder; },
    then: (resolve: (value: unknown) => unknown) => {
      if (!patch) return resolve({ data: visible(), error: null });
      state.updates.push({ values: patch, filters: { ...filters } });
      if (state.failUpdate) return resolve({ error: { message: "down" } });
      for (const row of visible()) Object.assign(row, patch);
      return resolve({ error: null });
    },
  };
  return builder;
}
function goalsTable() {
  const builder = { select: () => builder, eq: () => builder,
    maybeSingle: async () => ({ data: { id: goalId, status: "active" }, error: null }) };
  return builder;
}

const profile = { dsaEnabled: true };
function profilesTable() {
  const builder = { select: () => builder, eq: () => builder,
    maybeSingle: async () => ({ data: { dsa_enabled: profile.dsaEnabled }, error: null }) };
  return builder;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: userId } } }) },
    from: (name: string) => (name === "tasks" ? tasksTable() : name === "profiles" ? profilesTable() : goalsTable()),
  }),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "Asia/Kolkata" }) }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const dsaRequest = vi.fn();
const materializeDSATasks = vi.fn();
vi.mock("@/lib/dsa/service", async () => {
  class DSAError extends Error { constructor(message: string, public status = 503) { super(message); } }
  return { DSAError, dsaConfigured: () => true, dsaRequest: (...args: unknown[]) => dsaRequest(...args),
    materializeDSATasks: (...args: unknown[]) => materializeDSATasks(...args) };
});

const { POST } = await import("./route");

async function post(action: string, payload: Row) {
  const response = await POST(new NextRequest(`${ORIGIN}/api/dsa`, {
    method: "POST", headers: { origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ action, payload }),
  }));
  return { status: response.status, body: await response.json() };
}

describe("DSA session changes through /api/dsa", () => {
  const sessionId = randomUUID();
  const changeId = randomUUID();
  beforeEach(() => {
    state.tasks = [{ id: sessionId, user_id: userId, category: "dsa", status: "todo", status_reason: null }];
    state.failUpdate = false;
    state.updates = [];
    dsaRequest.mockReset();
    materializeDSATasks.mockReset();
    profile.dsaEnabled = true;
  });

  it("refuses students who have not turned DSA practice on", async () => {
    profile.dsaEnabled = false;
    const result = await post("change_preview", { goal_id: goalId, session_id: sessionId, change: "cancel" });
    expect(result.status).toBe(403);
    expect(result.body.error).toContain("Turn on DSA practice");
    expect(dsaRequest).not.toHaveBeenCalled();
  });

  it("previews a move through the service without touching Today", async () => {
    dsaRequest.mockResolvedValue({ change_id: changeId, confirmed: false });
    const result = await post("change_preview", { goal_id: goalId, session_id: sessionId, change: "move", new_date: "2099-01-02" });
    expect(result.status).toBe(200);
    expect(dsaRequest).toHaveBeenCalledWith(userId, `/v1/sessions/${sessionId}/changes`,
      { goal_id: goalId, action: "move", timezone: "Asia/Kolkata", new_date: "2099-01-02" });
    expect(state.updates).toHaveLength(0);
  });

  it("refuses to change a session whose task is completed, without calling the service", async () => {
    state.tasks[0].status = "completed";
    for (const action of ["change_preview", "change_confirm"]) {
      const result = await post(action, { goal_id: goalId, session_id: sessionId, change: "cancel", change_id: changeId });
      expect(result.status).toBe(409);
      expect(result.body.error).toContain("history is kept");
    }
    expect(dsaRequest).not.toHaveBeenCalled();
  });

  it("on confirm, marks only a still-todo task skipped with the reason and syncs Today", async () => {
    dsaRequest.mockResolvedValue({ goal_id: goalId, session: { session_id: sessionId }, replacement: { date: "2099-01-02" }, confirmed: true });
    const result = await post("change_confirm", { goal_id: goalId, session_id: sessionId, change_id: changeId });
    expect(result.status).toBe(200);
    expect(dsaRequest).toHaveBeenCalledWith(userId, `/v1/session-changes/${changeId}/confirm`,
      { session_id: sessionId, timezone: "Asia/Kolkata" });
    expect(state.tasks[0]).toMatchObject({ status: "skipped", status_reason: "DSA session moved to 2099-01-02" });
    expect(state.updates[0].filters).toMatchObject({ id: sessionId, user_id: userId, category: "dsa", status: "todo" });
    expect(materializeDSATasks).toHaveBeenCalledTimes(1);
  });

  it("lets the same confirmation be retried after Today's task failed to update", async () => {
    dsaRequest.mockResolvedValue({ goal_id: goalId, session: { session_id: sessionId }, replacement: null, confirmed: true });
    state.failUpdate = true;
    const failed = await post("change_confirm", { goal_id: goalId, session_id: sessionId, change_id: changeId });
    expect(failed.status).toBe(503);
    expect(failed.body.error).toContain("Confirm the same change again");
    state.failUpdate = false;
    expect((await post("change_confirm", { goal_id: goalId, session_id: sessionId, change_id: changeId })).status).toBe(200);
    expect(state.tasks[0]).toMatchObject({ status: "skipped", status_reason: "DSA session cancelled" });
    // A task skipped by an earlier change can still go through a retry.
    expect((await post("change_confirm", { goal_id: goalId, session_id: sessionId, change_id: changeId })).status).toBe(200);
  });

  it("rejects malformed ids before calling the service", async () => {
    expect((await post("change_preview", { goal_id: goalId, session_id: "x", change: "cancel" })).status).toBe(422);
    expect((await post("change_confirm", { goal_id: goalId, session_id: sessionId, change_id: "x" })).status).toBe(422);
    expect(dsaRequest).not.toHaveBeenCalled();
  });
});
