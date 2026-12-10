import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sessionTasks } from "@/lib/dsa/tasks";

export class DSAError extends Error {
  constructor(message: string, public status = 503) { super(message); }
}
export function dsaConfigured() { return Boolean(process.env.DSA_SERVICE_URL && process.env.DSA_API_KEY); }

export async function dsaRequest(userId: string, path: string, body?: unknown, method?: string): Promise<unknown> {
  if (!dsaConfigured()) throw new DSAError("The DSA service is not configured yet.");
  const base = new URL(process.env.DSA_SERVICE_URL!);
  if (base.protocol !== "https:" && !(base.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(base.hostname))) {
    throw new DSAError("The DSA service needs HTTPS outside localhost.");
  }
  let response: Response;
  try {
    response = await fetch(new URL(path, base), { method: method ?? (body === undefined ? "GET" : "POST"),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.DSA_API_KEY}`, "X-Student-ID": userId },
      body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(15000) });
  } catch { throw new DSAError("The DSA service is unavailable. Please try again."); }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data && typeof data.detail === "string" ? data.detail : "The DSA request could not be completed. Check the inputs and try again.";
    throw new DSAError(detail, [401, 403, 404, 409, 413, 422, 429].includes(response.status) ? response.status : 503);
  }
  return data;
}

/** Materialize only confirmed work for today. Replays cannot overwrite outcomes. */
export async function materializeDSATasks(supabase: SupabaseClient, userId: string, date: string) {
  if (!dsaConfigured()) return;
  const data = await dsaRequest(userId, `/v1/sessions?day=${encodeURIComponent(date)}`) as { sessions?: unknown };
  const { data: goals, error } = await supabase.from("goals").select("id").eq("user_id", userId).eq("status", "active");
  if (error) throw new DSAError("Could not check the owners of DSA goals.");
  const rows = sessionTasks(data.sessions, userId, date, new Set((goals ?? []).map(g => g.id)));
  if (rows.length) {
    const { error: saveError } = await supabase.from("tasks").upsert(rows, { onConflict: "id", ignoreDuplicates: true });
    if (saveError) throw new DSAError("Could not create today's DSA tasks. Retry; existing tasks will be preserved.");
  }
}
