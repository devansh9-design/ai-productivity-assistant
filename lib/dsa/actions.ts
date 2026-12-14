"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/require-user";
import { ensureDSAGoal, loadDSASettings } from "@/lib/dsa/settings";
import { errorFields, log } from "@/lib/log";

/** Turns DSA practice on or off. Turning it on attaches (or creates) the goal its planner uses. */
export async function setDSAEnabled(formData: FormData) {
  const { supabase, user } = await requireUser();
  const enabled = formData.get("enabled") === "on";
  try {
    const { error } = await supabase.from("profiles").update({ dsa_enabled: enabled }).eq("id", user.id);
    if (error) throw new Error(error.message);
    if (enabled) await ensureDSAGoal(supabase, user.id, (await loadDSASettings(supabase, user.id)).goalId);
  } catch (error) {
    log("error", "dsa.setting_failed", errorFields(error));
    return { error: "Could not save your DSA setting. Please try again." };
  }
  revalidatePath("/", "layout");
  return { message: enabled ? "DSA practice is on. Find it in the menu." : "DSA practice is off. Your DSA history is kept." };
}
