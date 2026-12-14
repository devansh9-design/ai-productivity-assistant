import Link from "next/link";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth/require-user";
import { DEFAULT_TIMEZONE, getTodayISODate, TIMEZONE_COOKIE_NAME } from "@/lib/tasks/timezone";
import { DSAManager } from "@/components/dsa-manager";
import { ensureDSAGoal, loadDSASettings } from "@/lib/dsa/settings";

export default async function DSAPage() {
  const { supabase, user } = await requireUser();
  const settings = await loadDSASettings(supabase, user.id);
  if (!settings.enabled) {
    return <article className="mx-auto max-w-2xl">
      <h1 className="text-3xl font-bold">DSA practice</h1>
      <p className="mt-3 text-slate-600">DSA practice is off. Turn it on in <Link href="/settings" className="text-indigo-700 underline">Settings</Link> to plan coding problems.</p>
    </article>;
  }
  const goal = await ensureDSAGoal(supabase, user.id, settings.goalId);
  const tz = (await cookies()).get(TIMEZONE_COOKIE_NAME)?.value || DEFAULT_TIMEZONE;
  return <article className="mx-auto max-w-5xl">
    <h1 className="text-3xl font-bold">DSA practice</h1>
    <DSAManager goalId={goal.id} today={getTodayISODate(tz)} deadline={goal.target_date} level={goal.level || "beginner"} />
  </article>;
}
