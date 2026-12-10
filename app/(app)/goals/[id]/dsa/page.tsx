import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/require-user";
import { DEFAULT_TIMEZONE, getTodayISODate, TIMEZONE_COOKIE_NAME } from "@/lib/tasks/timezone";
import { DSAManager } from "@/components/dsa-manager";

export default async function DSAPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) notFound();
  const { supabase, user } = await requireUser();
  const { data: goal } = await supabase.from("goals").select("id,title,level,target_date,status").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!goal || goal.status !== "active") notFound();
  const tz = (await cookies()).get(TIMEZONE_COOKIE_NAME)?.value || DEFAULT_TIMEZONE;
  return <article className="mx-auto max-w-5xl">
    <Link href={`/goals/${id}`} className="text-indigo-700 hover:underline">Back to {goal.title}</Link>
    <h1 className="mt-4 text-3xl font-bold">DSA study planner</h1>
    <p className="mt-2 text-slate-600">Choose practice, review the proposal, then confirm. Your daily planner finds time around your other commitments.</p>
    <DSAManager goalId={id} today={getTodayISODate(tz)} deadline={goal.target_date} level={goal.level || "beginner"} />
  </article>;
}
