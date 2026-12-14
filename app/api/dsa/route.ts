import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { DSAError, dsaConfigured, dsaRequest, materializeDSATasks } from "@/lib/dsa/service";
import { DEFAULT_TIMEZONE, getTodayISODate, TIMEZONE_COOKIE_NAME } from "@/lib/tasks/timezone";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function actor() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new DSAError("Sign in to use the DSA planner.", 401);
  // DSA is opt-in: only students who turned it on in Settings reach the scheduler.
  const { data: profile } = await supabase.from("profiles").select("dsa_enabled").eq("id", user.id).maybeSingle();
  if (!profile?.dsa_enabled) throw new DSAError("Turn on DSA practice in Settings first.", 403);
  return { supabase, user };
}
function fail(error: unknown) {
  return NextResponse.json({ error: error instanceof DSAError ? error.message : "Unable to complete the DSA request." },
    { status: error instanceof DSAError ? error.status : 500 });
}
async function today() {
  const tz = (await cookies()).get(TIMEZONE_COOKIE_NAME)?.value || DEFAULT_TIMEZONE;
  return { date: getTodayISODate(tz), timezone: tz };
}

type ConfirmedChange = { goal_id?: string; session?: { session_id?: string }; replacement?: { date: string } | null };

/** Work already started or finished in Today keeps its history and cannot be changed. */
async function assertTaskChangeable(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, sessionId: string) {
  const { data: task, error } = await supabase.from("tasks").select("status,status_reason").eq("id", sessionId).eq("user_id", userId).maybeSingle();
  if (error) throw new DSAError("Could not check this session's task in Today.");
  if (!task || task.status === "todo") return;
  if (task.status === "skipped" && /^DSA session (cancelled|moved to )/.test(task.status_reason ?? "")) return;
  throw new DSAError("This session's task in Today is already completed or skipped, so its history is kept and it cannot be changed.", 409);
}

export async function GET(request: NextRequest) {
  try {
    const { user } = await actor();
    if (!dsaConfigured()) return NextResponse.json({ configured: false });
    const sheet = request.nextUrl.searchParams.get("sheet");
    if (sheet) {
      if (!["striver-a2z", "love-babbar-450", "competitive-programming-roadmap"].includes(sheet)) throw new DSAError("Unknown sheet.", 422);
      return NextResponse.json(await dsaRequest(user.id, `/v1/sheets/${sheet}/entries`));
    }
    const local = await today();
    const goal = request.nextUrl.searchParams.get("goal");
    if (goal !== null && !UUID.test(goal)) throw new DSAError("Choose a valid goal.", 422);
    const [history, sessions, concepts, coverage, upcoming] = await Promise.all([
      dsaRequest(user.id, "/v1/progress"), dsaRequest(user.id, `/v1/sessions?day=${local.date}`),
      dsaRequest(user.id, "/v1/concepts"), dsaRequest(user.id, "/v1/coverage"),
      // Sessions are scoped by the student id; the goal only narrows the list.
      goal ? dsaRequest(user.id, `/v1/upcoming?goal_id=${goal}&from_day=${local.date}`) : Promise.resolve(null),
    ]);
    return NextResponse.json({ configured: true, history, sessions, concepts, coverage, upcoming });
  } catch (error) { return fail(error); }
}

export async function POST(request: NextRequest) {
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin) throw new DSAError("Invalid request origin.", 403);
    const { supabase, user } = await actor();
    const text = await request.text();
    if (Buffer.byteLength(text) > 131072) throw new DSAError("DSA request is too large.", 413);
    let body;
    try { body = JSON.parse(text); } catch { throw new DSAError("Invalid JSON.", 422); }
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new DSAError("Invalid DSA request.", 422);
    const { action, payload } = body;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new DSAError("Invalid DSA payload.", 422);
    const local = await today();
    if (action === "recommend") return NextResponse.json(await dsaRequest(user.id, "/v1/recommendations", payload));
    if (action === "sync") {
      await materializeDSATasks(supabase, user.id, local.date);
      revalidatePath("/today");
      return NextResponse.json({ message: "Today's confirmed DSA work is ready in Today." });
    }
    if (!UUID.test(payload.goal_id ?? "")) throw new DSAError("Choose a valid goal.", 422);
    const { data: goal, error } = await supabase.from("goals").select("id,status").eq("id", payload.goal_id).eq("user_id", user.id).maybeSingle();
    if (error || !goal || goal.status !== "active") throw new DSAError("That active goal was not found.", 404);
    if (action === "preview") return NextResponse.json(await dsaRequest(user.id, "/v1/proposals", { ...payload, timezone: local.timezone }));
    if (action === "attempt") {
      const result = await dsaRequest(user.id, "/v1/attempts", { ...payload, timezone: local.timezone });
      if (payload.session_id) {
        const { error: taskError } = await supabase.from("tasks").update({
          status: payload.outcome === "skipped" ? "skipped" : "completed",
          status_reason: payload.outcome === "skipped" ? "Skipped DSA study session" : null,
          actual_minutes: payload.minutes,
          completed_at: payload.outcome === "skipped" ? null : new Date().toISOString(),
        }).eq("id", payload.session_id).eq("user_id", user.id).eq("goal_id", payload.goal_id).eq("category", "dsa");
        if (taskError) throw new DSAError("Attempt saved, but task status could not be updated. Retry with the same attempt ID.");
      }
      revalidatePath("/today");
      return NextResponse.json(result);
    }
    if (action === "change_preview" || action === "change_confirm") {
      if (!UUID.test(payload.session_id ?? "")) throw new DSAError("Choose a valid session.", 422);
      await assertTaskChangeable(supabase, user.id, payload.session_id);
      if (action === "change_preview") {
        return NextResponse.json(await dsaRequest(user.id, `/v1/sessions/${payload.session_id}/changes`, {
          goal_id: payload.goal_id, action: payload.change, timezone: local.timezone,
          ...(payload.new_date === undefined ? {} : { new_date: payload.new_date }) }));
      }
      if (!UUID.test(payload.change_id ?? "")) throw new DSAError("Choose a valid change.", 422);
      const result = await dsaRequest(user.id, `/v1/session-changes/${payload.change_id}/confirm`, { session_id: payload.session_id, timezone: local.timezone }) as ConfirmedChange;
      if (result.session?.session_id !== payload.session_id || result.goal_id !== payload.goal_id) {
        throw new DSAError("That change belongs to a different session.", 409);
      }
      // A task already in Today is kept and marked skipped, so its history and any
      // calendar event stay as they are; the moved session gets its own task on its new date.
      const reason = result.replacement ? `DSA session moved to ${result.replacement.date}` : "DSA session cancelled";
      const { error: taskError } = await supabase.from("tasks").update({ status: "skipped", status_reason: reason })
        .eq("id", payload.session_id).eq("user_id", user.id).eq("category", "dsa").eq("status", "todo");
      if (taskError) throw new DSAError("The change is saved, but Today's task could not be updated. Confirm the same change again to retry.");
      await materializeDSATasks(supabase, user.id, local.date);
      revalidatePath("/today");
      return NextResponse.json(result);
    }
    if (action === "confirm" && UUID.test(payload.proposal_id ?? "")) {
      const result = await dsaRequest(user.id, `/v1/proposals/${payload.proposal_id}/confirm`, {});
      await materializeDSATasks(supabase, user.id, local.date);
      revalidatePath("/today");
      return NextResponse.json(result);
    }
    throw new DSAError("Unknown DSA action.", 422);
  } catch (error) { return fail(error); }
}
