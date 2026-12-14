"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/require-user";
import { log } from "@/lib/log";
import { parseOnboarding, type OnboardingInput } from "@/lib/onboarding/wizard";
import { getTodayISODate } from "@/lib/tasks/timezone";
import { ensureDSAGoal } from "@/lib/dsa/settings";

/**
 * Saves the onboarding wizard in one transaction (complete_onboarding).
 * Returns { error } for anything the student can fix; the wizard moves on to
 * Today only after { ok: true }.
 */
export async function completeOnboarding(input: OnboardingInput): Promise<{ ok: true } | { error: string }> {
  const { supabase, user } = await requireUser();

  let today: string;
  try {
    today = getTodayISODate(input.timeZone);
  } catch {
    return { error: "Choose your timezone." };
  }
  const parsed = parseOnboarding(input, today);
  if (!parsed.ok) return { error: parsed.error };

  const { payload } = parsed;
  const { error } = await supabase.rpc("complete_onboarding", {
    p_display_name: payload.displayName,
    p_college_year: payload.collegeYear,
    p_timezone: payload.timeZone,
    p_week: payload.week,
    p_goals: payload.goals.length ? payload.goals : null,
  });
  if (error) {
    log("error", "onboarding.save_failed", { userId: user.id, code: error.code, message: error.message });
    return { error: "Your setup could not be saved. Please try again." };
  }

  // DSA is opt-in. A failure here never blocks onboarding; it can be turned on in Settings.
  if (input.practiseDSA) {
    try {
      const { error: dsaError } = await supabase.from("profiles").update({ dsa_enabled: true }).eq("id", user.id);
      if (dsaError) throw new Error(dsaError.message);
      // A DSA goal added in this wizard becomes the planner's goal; otherwise one is created.
      const { data: dsaGoal } = await supabase.from("goals").select("id").eq("user_id", user.id).eq("status", "active")
        .ilike("title", "%dsa%").order("created_at").limit(1).maybeSingle<{ id: string }>();
      await ensureDSAGoal(supabase, user.id, dsaGoal?.id ?? null);
    } catch (dsaError) {
      log("error", "onboarding.dsa_failed", { userId: user.id, message: dsaError instanceof Error ? dsaError.message : String(dsaError) });
    }
  }

  log("info", "onboarding.completed", { userId: user.id, rules: payload.week?.length ?? null, goals: payload.goals.length });
  revalidatePath("/", "layout");
  return { ok: true };
}
