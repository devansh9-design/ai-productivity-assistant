import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

export const DSA_GOAL_TITLE = "DSA practice";

export interface DSASettings {
  enabled: boolean;
  goalId: string | null;
}

/** Whether the student turned DSA practice on, and the goal its planner uses. */
export async function loadDSASettings(supabase: SupabaseClient, userId: string): Promise<DSASettings> {
  const { data, error } = await supabase.from("profiles").select("dsa_enabled,dsa_goal_id").eq("id", userId)
    .maybeSingle<{ dsa_enabled: boolean | null; dsa_goal_id: string | null }>();
  if (error) throw new Error("Could not read your DSA setting.");
  return { enabled: Boolean(data?.dsa_enabled), goalId: data?.dsa_goal_id ?? null };
}

/**
 * The active goal the DSA planner is attached to, creating a "DSA practice" goal when the
 * saved one is missing or no longer active.
 */
export async function ensureDSAGoal(supabase: SupabaseClient, userId: string, goalId: string | null) {
  if (goalId) {
    const { data } = await supabase.from("goals").select("id,title,level,target_date,status").eq("id", goalId).eq("user_id", userId)
      .maybeSingle<DSAGoal & { status: string }>();
    if (data && data.status === "active") return data;
  }
  const { data: goal, error } = await supabase.from("goals")
    .insert({ user_id: userId, title: DSA_GOAL_TITLE, category: "placement", plan_source: "manual", description: "Data structures and algorithms practice." })
    .select("id,title,level,target_date").single<DSAGoal>();
  if (error || !goal) throw new Error("Could not create the DSA practice goal.");
  const { error: linkError } = await supabase.from("profiles").update({ dsa_goal_id: goal.id }).eq("id", userId);
  if (linkError) throw new Error("Could not save the DSA practice goal.");
  return goal;
}

export interface DSAGoal {
  id: string;
  title: string;
  level: string | null;
  target_date: string | null;
}
