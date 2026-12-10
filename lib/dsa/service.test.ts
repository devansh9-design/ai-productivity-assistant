import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DSAError, dsaConfigured, dsaRequest, materializeDSATasks } from "@/lib/dsa/service";

const USER = "11111111-1111-4111-8111-111111111111";
const GOAL = "22222222-2222-4222-8222-222222222222";
const DATE = "2026-12-10";

function respond(status: number, body: unknown) {
  return vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

beforeEach(() => {
  vi.stubEnv("DSA_SERVICE_URL", "http://127.0.0.1:8001");
  vi.stubEnv("DSA_API_KEY", "test-key");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("dsaRequest", () => {
  it("is off until both the URL and the key are set", () => {
    expect(dsaConfigured()).toBe(true);
    vi.stubEnv("DSA_API_KEY", "");
    expect(dsaConfigured()).toBe(false);
  });

  it("sends the server key and the signed-in student's id", async () => {
    const fetch = respond(200, { ok: true });
    vi.stubGlobal("fetch", fetch);
    expect(await dsaRequest(USER, "/v1/progress")).toEqual({ ok: true });
    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toBe("http://127.0.0.1:8001/v1/progress");
    expect(init.method).toBe("GET");
    expect(init.headers).toMatchObject({ Authorization: "Bearer test-key", "X-Student-ID": USER });
  });

  it("posts a body as JSON", async () => {
    const fetch = respond(200, {});
    vi.stubGlobal("fetch", fetch);
    await dsaRequest(USER, "/v1/attempts", { a: 1 });
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: "POST", body: JSON.stringify({ a: 1 }) });
  });

  it("refuses plain HTTP to anything but localhost", async () => {
    vi.stubEnv("DSA_SERVICE_URL", "http://dsa.example.com");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(dsaRequest(USER, "/v1/progress")).rejects.toThrow("needs HTTPS");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("passes the service's message and a known status through", async () => {
    vi.stubGlobal("fetch", respond(409, { detail: "Attempt history changed. Preview again." }));
    const error = await dsaRequest(USER, "/v1/proposals/x/confirm", {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DSAError);
    expect(error).toMatchObject({ message: "Attempt history changed. Preview again.", status: 409 });
  });

  it("reports an unexpected status or an unreachable service as unavailable", async () => {
    vi.stubGlobal("fetch", respond(500, { detail: { internal: true } }));
    await expect(dsaRequest(USER, "/v1/progress")).rejects.toMatchObject({ status: 503 });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    await expect(dsaRequest(USER, "/v1/progress")).rejects.toThrow("unavailable");
  });
});

describe("materializeDSATasks", () => {
  function fakeSupabase(ownGoals: string[], saveError: { message: string } | null = null) {
    const upserts: Array<{ rows: unknown[]; options: unknown }> = [];
    const goals = { select: () => goals, eq: () => goals, then: (resolve: (v: unknown) => unknown) => resolve({ data: ownGoals.map((id) => ({ id })), error: null }) };
    const tasks = { upsert: (rows: unknown[], options: unknown) => { upserts.push({ rows, options }); return Promise.resolve({ error: saveError }); } };
    return { supabase: { from: (table: string) => (table === "goals" ? goals : tasks) } as never, upserts };
  }
  const session = { session_id: "44444444-4444-4444-8444-444444444444", goal_id: GOAL, problem_id: "leetcode:1", title: "Two Sum", date: DATE, kind: "practice", estimated_minutes: 30 };

  it("does nothing when the service is not configured", async () => {
    vi.stubEnv("DSA_SERVICE_URL", "");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { supabase, upserts } = fakeSupabase([GOAL]);
    await materializeDSATasks(supabase, USER, DATE);
    expect(fetch).not.toHaveBeenCalled();
    expect(upserts).toEqual([]);
  });

  it("inserts the day's sessions without overwriting tasks that already exist", async () => {
    vi.stubGlobal("fetch", respond(200, { sessions: [session] }));
    const { supabase, upserts } = fakeSupabase([GOAL]);
    await materializeDSATasks(supabase, USER, DATE);
    expect(upserts).toHaveLength(1);
    expect(upserts[0].options).toEqual({ onConflict: "id", ignoreDuplicates: true });
    expect(upserts[0].rows).toHaveLength(1);
  });

  it("writes nothing for sessions on goals the student does not own", async () => {
    vi.stubGlobal("fetch", respond(200, { sessions: [session] }));
    const { supabase, upserts } = fakeSupabase([]);
    await materializeDSATasks(supabase, USER, DATE);
    expect(upserts).toEqual([]);
  });

  it("reports a failed save", async () => {
    vi.stubGlobal("fetch", respond(200, { sessions: [session] }));
    const { supabase } = fakeSupabase([GOAL], { message: "denied" });
    await expect(materializeDSATasks(supabase, USER, DATE)).rejects.toThrow("Could not create today's DSA tasks");
  });
});
