import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
const state = { dsaConfigured: true, dsaFails: false, deleteFails: false };

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: async () => ({ user: { id: "user-1", email: "a@example.com" },
    supabase: { auth: { signOut: async () => { calls.push("signOut"); } } } }),
}));
vi.mock("@/lib/google/oauth", () => ({
  getValidAccessToken: async () => ({ token: "t" }),
  revokeGoogleToken: async () => { calls.push("revokeGoogle"); },
}));
vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: () => ({ auth: { admin: { deleteUser: async () => {
    calls.push("deleteUser");
    return { error: state.deleteFails ? { message: "down" } : null };
  } } } }),
}));
vi.mock("@/lib/dsa/service", () => ({
  dsaConfigured: () => state.dsaConfigured,
  dsaRequest: async (userId: string, path: string, body: unknown, method: string) => {
    calls.push(`dsa ${method} ${path} ${userId}`);
    if (state.dsaFails) throw new Error("unreachable");
    return { deleted: true };
  },
}));
vi.mock("@/lib/log", () => ({ log: vi.fn(), errorFields: () => ({}) }));

const { deleteAccount } = await import("./actions");
const confirm = () => { const form = new FormData(); form.set("confirm_email", "a@example.com"); return form; };

describe("deleteAccount and DSA history", () => {
  beforeEach(() => { calls.length = 0; Object.assign(state, { dsaConfigured: true, dsaFails: false, deleteFails: false }); });

  it("deletes the student's DSA history first, then the account", async () => {
    expect(await deleteAccount(confirm())).toEqual({ ok: true });
    expect(calls).toEqual(["dsa DELETE /v1/student-data user-1", "revokeGoogle", "deleteUser", "signOut"]);
  });

  it("deletes nothing if the DSA history cannot be deleted", async () => {
    state.dsaFails = true;
    const result = await deleteAccount(confirm());
    expect(result).toEqual({ error: expect.stringContaining("account was not deleted") });
    expect(calls).toEqual(["dsa DELETE /v1/student-data user-1"]);
  });

  it("says the DSA history is gone if the account deletion then fails", async () => {
    state.deleteFails = true;
    const result = await deleteAccount(confirm());
    expect(result).toEqual({ error: expect.stringContaining("DSA practice history was already removed") });
  });

  it("skips the scheduler when it is not configured", async () => {
    state.dsaConfigured = false;
    expect(await deleteAccount(confirm())).toEqual({ ok: true });
    expect(calls).toEqual(["revokeGoogle", "deleteUser", "signOut"]);
  });
});
