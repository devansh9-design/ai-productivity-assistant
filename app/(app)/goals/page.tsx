import Link from "next/link";
import { cookies } from "next/headers";
import { ChevronRight, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { createGoal } from "@/lib/goals/actions";
import { daysBetween } from "@/lib/goals/roadmap";
import { loadGoalSummaries, type GoalSummary } from "@/lib/goals/load";
import { DEFAULT_TIMEZONE, getTodayISODate, TIMEZONE_COOKIE_NAME } from "@/lib/tasks/timezone";
import { ActionForm } from "@/components/action-form";
import { ActionSubmitButton } from "@/components/action-submit-button";
import { GoalFields } from "@/components/goals/goal-fields";
import { EmptyState, StatusBadge } from "@/components/status-badge";

function dateLabel(value: string) {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function GoalCard({ goal, today }: { goal: GoalSummary; today: string }) {
  const daysLeft = goal.target_date ? daysBetween(today, goal.target_date) - 1 : null;
  const when = goal.target_date && goal.status === "active" && daysLeft !== null
    ? daysLeft < 0 ? `${-daysLeft} days over` : daysLeft === 0 ? "Due today" : `${daysLeft} days left`
    : goal.target_date ? `By ${dateLabel(goal.target_date)}` : null;
  return (
    <Link href={`/goals/${goal.id}`} className="group flex items-center justify-between gap-3 card px-5 py-4 transition-colors hover:border-indigo-300">
      <div className="min-w-0">
        <h2 className="font-semibold text-slate-900">{goal.title}</h2>
        {(when || goal.status !== "active") && (
          <p className={`mt-0.5 text-sm ${daysLeft !== null && daysLeft < 0 && goal.status === "active" ? "text-rose-600" : "text-slate-500"}`}>
            {goal.status !== "active" ? <StatusBadge status={goal.status} /> : when}
          </p>
        )}
      </div>
      <ChevronRight aria-hidden="true" className="h-5 w-5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

export default async function GoalsPage() {
  const supabase = await createClient();
  const today = getTodayISODate((await cookies()).get(TIMEZONE_COOKIE_NAME)?.value || DEFAULT_TIMEZONE);
  let goals: GoalSummary[] = [];
  let loadError: string | null = null;
  try {
    goals = await loadGoalSummaries(supabase);
  } catch (error) {
    loadError = error instanceof Error ? error.message : "Could not load goals.";
  }
  const active = goals.filter((goal) => goal.status === "active");
  const others = goals.filter((goal) => goal.status !== "active");

  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-4xl">
      <h1 id="page-title" className="text-3xl font-bold tracking-tight text-slate-900">Goals</h1>

      <details className="group mt-8 card">
        <summary className="flex cursor-pointer list-none items-center gap-2 p-5 text-base font-semibold text-slate-900">
          <Plus aria-hidden="true" className="h-5 w-5 text-indigo-600 transition-transform group-open:rotate-45" />New goal
        </summary>
        <ActionForm action={createGoal} className="border-t border-slate-200 p-5">
          <GoalFields idPrefix="new-goal" />
          <ActionSubmitButton pendingLabel="Adding…" className="mt-4 btn-primary">Add goal</ActionSubmitButton>
        </ActionForm>
      </details>

      {loadError && <p role="alert" className="mt-6 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">{loadError}</p>}
      {!loadError && goals.length === 0 && (
        <div className="mt-6"><EmptyState title="No goals yet" description="Add one above, like getting fit or preparing for placements." /></div>
      )}

      {active.length > 0 && <div className="mt-6 space-y-3">{active.map((goal) => <GoalCard key={goal.id} goal={goal} today={today} />)}</div>}
      {others.length > 0 && (
        <>
          <details className="mt-8">
            <summary className="cursor-pointer text-sm font-medium text-slate-600">Completed and archived ({others.length})</summary>
            <div className="mt-3 space-y-3">{others.map((goal) => <GoalCard key={goal.id} goal={goal} today={today} />)}</div>
          </details>
        </>
      )}
    </section>
  );
}
