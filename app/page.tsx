import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Personal Assistant · AI planner for goals, tasks and daily reviews",
  description:
    "Turn long-term goals into month, week and day plans. The AI drafts today's plan from your check-in and calendar; you confirm every change.",
};

const LOOP = [
  { step: "Morning", text: "Check in with the time and energy you have. The AI drafts today's plan around your calendar." },
  { step: "Day", text: "Work through the plan. Reschedule, defer or ask the assistant for a new slot." },
  { step: "Evening", text: "Log what actually got done, with numbers. The AI's feedback shapes tomorrow." },
];

const FEATURES = [
  { title: "Goals with roadmaps", text: "Each goal has a target date and a baseline → target metric. Let the AI draft the roadmap or build it yourself." },
  { title: "Routines", text: "Gym Mon/Wed/Fri, two DSA problems a day: routines turn into daily tasks automatically." },
  { title: "AI that proposes, you confirm", text: "Gemini plans come back as schema-validated JSON. Nothing is saved or synced until you approve it." },
  { title: "Google Calendar sync", text: "Reads your events so plans work around them, and writes confirmed tasks back." },
  { title: "Today, week and month views", text: "Plus a weekly review with targets for the next week." },
  { title: "Private by design", text: "Postgres Row Level Security on every table; each account can only ever read its own data." },
];

const SAMPLE_PLAN = [
  { time: "07:30", title: "Gym: upper body", tag: "Routine" },
  { time: "10:00", title: "Lecture: DBMS", tag: "Calendar" },
  { time: "14:00", title: "2 DSA problems (graphs)", tag: "Goal: placements" },
  { time: "16:30", title: "Finish OS assignment", tag: "Due tomorrow" },
];

/**
 * Public landing page for signed-out visitors (the middleware lets "/" through).
 * Signed-in users go straight to Today, as before.
 */
export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) redirect("/today");

  return (
    <main className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:py-16">
        <header className="flex items-center justify-between">
          <p className="text-sm font-semibold text-indigo-600">Personal Assistant</p>
          <Link href="/login" className="text-sm font-medium text-slate-700 hover:text-slate-900">
            Sign in
          </Link>
        </header>

        <section className="mt-12 grid gap-10 lg:grid-cols-2 lg:items-center">
          <div>
            <h1 className="text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
              Turn long-term goals into today&apos;s plan.
            </h1>
            <p className="mt-4 text-lg leading-7 text-slate-600">
              A planner that breaks goals into month, week and day plans, then runs a daily loop with you. The AI
              proposes; you confirm. Nothing important changes without your say.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/login?mode=sign-up" className="btn-primary">
                Create a free account
              </Link>
              <Link href="/login" className="btn-secondary">
                Sign in
              </Link>
            </div>
          </div>

          <div className="card p-5" aria-label="Example of a daily plan">
            <div className="flex items-baseline justify-between">
              <p className="font-semibold text-slate-900">Today</p>
              <p className="text-xs text-slate-500">Example plan</p>
            </div>
            <ul className="mt-4 space-y-3">
              {SAMPLE_PLAN.map((item) => (
                <li key={item.time} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2">
                  <span className="w-12 shrink-0 font-mono text-sm text-slate-500">{item.time}</span>
                  <span className="flex-1 text-sm text-slate-800">{item.title}</span>
                  <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700">{item.tag}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 rounded-lg bg-slate-100 px-3 py-2 text-xs leading-5 text-slate-600">
              AI suggestion: move &ldquo;Finish OS assignment&rdquo; before the DSA block. You have more energy
              earlier today. <span className="font-medium text-slate-800">Confirm · Dismiss</span>
            </p>
          </div>
        </section>

        <section className="mt-16" aria-labelledby="loop-heading">
          <h2 id="loop-heading" className="text-xl font-semibold text-slate-900">
            The daily loop
          </h2>
          <ol className="mt-4 grid gap-4 sm:grid-cols-3">
            {LOOP.map((item, i) => (
              <li key={item.step} className="card p-5">
                <p className="text-sm font-semibold text-indigo-600">
                  {i + 1}. {item.step}
                </p>
                <p className="mt-2 text-sm leading-6 text-slate-600">{item.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-16" aria-labelledby="features-heading">
          <h2 id="features-heading" className="text-xl font-semibold text-slate-900">
            What&apos;s inside
          </h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <li key={f.title} className="card p-5">
                <p className="font-medium text-slate-900">{f.title}</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">{f.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <footer className="mt-16 flex flex-wrap gap-x-6 gap-y-2 border-t border-slate-200 pt-6 text-sm text-slate-500">
          <Link href="/privacy" className="hover:text-slate-700">
            Privacy
          </Link>
          <a href="https://github.com/devansh9-design/ai-productivity-assistant" className="hover:text-slate-700">
            Source on GitHub
          </a>
        </footer>
      </div>
    </main>
  );
}
