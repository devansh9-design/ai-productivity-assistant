import { describe, expect, it, vi } from "vitest";
import { clearCalendarReconnect } from "@/lib/integrations/status";

function fakeSupabase(updateError: { message: string } | null = null) {
  const upserts: Array<Record<string, unknown>> = [];
  const updates: Array<{ fields: Record<string, unknown>; filters: Array<[string, unknown]> }> = [];
  const supabase = {
    from: vi.fn(() => ({
      upsert: vi.fn((row: Record<string, unknown>) => { upserts.push(row); return Promise.resolve({ error: null }); }),
      update: vi.fn((fields: Record<string, unknown>) => {
        const entry = { fields, filters: [] as Array<[string, unknown]> };
        updates.push(entry);
        const chain = {
          eq: vi.fn((column: string, value: unknown) => { entry.filters.push([column, value]); return chain; }),
          then: (resolve: (value: unknown) => unknown) => resolve({ error: updateError }),
        };
        return chain;
      }),
    })),
  };
  return { supabase, upserts, updates };
}

describe("clearCalendarReconnect", () => {
  it("ends the needs-reconnecting state and clears only a recorded reconnect-required problem", async () => {
    const { supabase, upserts, updates } = fakeSupabase();
    await clearCalendarReconnect(supabase as never, "user-1");

    expect(upserts).toEqual([expect.objectContaining({ user_id: "user-1", provider: "google_calendar", needs_reconnect: false })]);
    expect(updates).toHaveLength(1);
    // All four error columns together, as the table's check constraint requires.
    expect(updates[0].fields).toEqual({ last_error_at: null, last_error_operation: null, last_error_code: null, last_error_message: null });
    expect(updates[0].filters).toEqual([["user_id", "user-1"], ["provider", "google_calendar"], ["last_error_code", "reconnect_required"]]);
  });

  it("is best effort: a failed clear never throws into the connect flow", async () => {
    const { supabase } = fakeSupabase({ message: "permission denied" });
    await expect(clearCalendarReconnect(supabase as never, "user-1")).resolves.toBeUndefined();
  });
});
