# AI Productivity Assistant

**Live:** [ai-productivity-assistant-eta.vercel.app](https://ai-productivity-assistant-eta.vercel.app)

A multi-user planner that turns long-term goals into month, week and day plans, then runs a daily loop. In the morning you check in, the AI drafts today's plan, you do the work, and in the evening you log what got done. The AI then gives feedback that shapes tomorrow. The AI proposes and you confirm: nothing important changes without your say.

## Features

- **Goals with roadmaps.** Each goal has a category, a target date and a baseline → target metric. The AI can draft the roadmap, or you build it yourself.
- **Routines** (e.g. gym Mon/Wed/Fri, 2 DSA problems a day) that turn into daily tasks automatically.
- **Morning check-in and evening log.** The check-in records the time and energy you have today. The log records what you actually did, with numbers.
- **AI daily plans and feedback** (Gemini), returned as schema-validated JSON.
- **Today, week and month views**, plus a weekly review.
- **Google Calendar sync** over OAuth 2.0. It reads your events so plans work around them, and it writes planned tasks back.
- **Data export** and a privacy page. Sign-in uses Supabase Auth with email and password reset.

## Engineering highlights

- **Each user's data stays separate.** Every table has Postgres Row Level Security, created across 38 SQL migrations. Trigger-based checks stop a foreign key from pointing at another user's row, which RLS alone does not prevent. Server Actions also filter by `user_id` as a second layer of protection.
- **The AI path keeps working when a model fails.** A 3-model Gemini fallback chain gives each model a 20 s timeout and an output cap. Rate limits apply per user and globally to stay inside the free quota. Model output is checked against a schema before anything is saved.
- **Time zones are handled correctly.** "Today", "overdue" and "due soon" are computed in the user's own time zone, with tests for DST changes and leap days.
- **Tests and CI.**
  - 380+ Vitest tests cover dates and time zones, OAuth, AI output checking, check-ins, feedback and export.
  - `npm run test:rls` runs a row-level-security regression test with two real accounts against a live Supabase project.
  - A CI workflow applies every migration, in order, to a clean Postgres container.

## Tech stack

Next.js 15 (App Router, Server Actions) · React 19 · TypeScript · Supabase (Postgres, Auth, RLS) · Gemini API · Google Calendar API · Tailwind CSS · Vitest · GitHub Actions · Vercel

## Running locally

1. Create a Supabase project and enable email sign-in. In Auth → URL Configuration, add `http://localhost:3000/auth/callback` as a redirect URL.
2. Copy `.env.example` to `.env.local` and fill it in: the Supabase URL and publishable key, plus `GEMINI_API_KEY` and the Google OAuth values if you want AI and Calendar. Server-only keys must never get a `NEXT_PUBLIC_` prefix.
3. Apply every file in `supabase/migrations/` in order, using the Supabase CLI (`supabase db push`) or the SQL editor.
4. Run `npm install` and then `npm run dev`.

```bash
npm test            # unit tests
npm run typecheck
npm run lint
npm run test:rls    # needs a Supabase project and two test accounts (see the script header)
```

Design notes and plans for each phase are in [`docs/planning/`](docs/planning).
