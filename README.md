# AI Productivity Assistant

**Live:** [ai-productivity-assistant-eta.vercel.app](https://ai-productivity-assistant-eta.vercel.app). The home page explains the app without signing in; creating an account is free.

A multi-user planner that turns long-term goals into month, week and day plans, then runs a daily loop. In the morning you check in, the AI drafts today's plan, you do the work, and in the evening you log what got done. The AI then gives feedback that shapes tomorrow. The AI proposes and you confirm: nothing important changes without your say.

## Features

- **Goals with roadmaps.** Each goal has a category, a target date and a baseline → target metric. The AI can draft the roadmap, or you build it yourself.
- **Routines** (e.g. gym Mon/Wed/Fri, 2 DSA problems a day) that turn into daily tasks automatically.
- **Morning check-in and evening log.** The check-in records the time and energy you have today. The log records what you actually did, with numbers.
- **AI daily plans and feedback** (Gemini), returned as schema-validated JSON.
- **Today, week and month views**, plus a weekly review.
- **Google Calendar sync** over OAuth 2.0. It reads your events so plans work around them, and it writes planned tasks back.
- **Data export** and a privacy page. Sign-in uses Supabase Auth with email and password reset.

## Student access

Email verification is automatic after the one-time Supabase setup: enable **Confirm email**, configure custom SMTP and production URLs, and install the email templates in `supabase/templates/` through the hosted dashboard. Signup requests the email automatically; clicking its link verifies the address and starts a session without administrator approval. The callback also accepts older PKCE links. See [launch-checklist.md](docs/planning/launch-checklist.md) for configuration and live email checks.

Google Calendar remains optional, with manual tester enrollment. Keep the Google OAuth app in **Testing** and add each student's Google account to its test-user list before they connect in Settings. Registering or confirming an app account does not grant Calendar access.

## Engineering highlights

- **Each user's data stays separate.** Every table has Postgres Row Level Security, created across 38 SQL migrations. Trigger-based checks stop a foreign key from pointing at another user's row, which RLS alone does not prevent. Server Actions also filter by `user_id` as a second layer of protection.
- **The AI path keeps working when a model fails.** A 3-model Gemini fallback chain gives each model a 20 s timeout and an output cap. Rate limits apply per user and globally to stay inside the free quota. Model output is checked against a schema before anything is saved.
- **Time zones are handled correctly.** "Today", "overdue" and "due soon" are computed in the user's own time zone, with tests for DST changes and leap days.
- **Tests and CI.**
  - 380+ Vitest tests cover dates and time zones, OAuth, AI output checking, check-ins, feedback and export.
  - `npm run test:rls` runs a row-level-security regression test with two real accounts against a live Supabase project.
  - A CI workflow applies every migration, in order, to a clean Postgres container.

## How it works

```
Browser (React 19, Server Components)
   │  Server Actions / Route Handlers, all on the server
   ▼
Next.js on Vercel ──► Supabase Postgres (RLS on every table, user_id filters)
   │                  └─ Supabase Auth (email + password, confirmation, reset)
   ├──► Gemini API       AI plans, roadmaps, feedback (server-only key)
   └──► Google Calendar  OAuth 2.0; tokens stored server-side via the service-role client
```

An AI request goes through these steps:

1. **Rate limit.** The request is checked against a per-user limit and a global daily cap (`lib/ai/rate-limit.ts`, `AI_GLOBAL_REQUESTS_PER_DAY`).
2. **Context.** It is built from today's plan, calendar availability, open tasks, goals and recent check-ins (`lib/ai/context.ts`).
3. **Gemini.** The request goes to `gemini-3.5-flash-lite`, then `gemini-3.5-flash`, then `gemini-3.6-flash`. Each model has a 20 s timeout and an output cap (`lib/gemini.ts`).
4. **Validation.** The JSON reply is checked against the proposal schema (`lib/ai/validate-proposal.ts`). Invalid output is rejected and never saved.
5. **Confirmation.** The user previews the proposal and confirms it. Only then does an existing validated Server Action write to the database or Calendar. The model never writes directly.

## Project structure

| Path | What's there |
|---|---|
| `app/(app)/` | Signed-in pages: Today, Week, Month, Goals, AI assistant, Review, Settings |
| `app/page.tsx` | Public landing page (signed-in users go to `/today`) |
| `app/api/` | Route handlers: AI chat and history, export, auth, time-zone check |
| `lib/ai/`, `lib/gemini.ts` | Prompt context, proposal schema and validation, rate limits, model fallback |
| `lib/google/` | OAuth, Calendar reads and planner-event write-back |
| `lib/{tasks,plans,goals,routines,checkins,review,…}/` | Server Actions and domain logic, each with tests |
| `lib/supabase/` | Browser, server, middleware and service-role clients |
| `supabase/migrations/` | 38 SQL migrations: schema, RLS policies, cross-user FK triggers, grants |
| `scripts/rls-regression-test.mjs` | Two-account RLS check against a live project |
| `.github/workflows/` | App verification (tests, typecheck, lint, build) and clean-DB migration check |
| `docs/planning/` | Phase plans, review notes, launch checklist |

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

## Roadmap

- **Plan tomorrow the evening before** ([#16](https://github.com/devansh9-design/ai-productivity-assistant/issues/16)). Generation and confirmation currently work only on today's date.

## License

Copyright (c) 2026 Devansh. All rights reserved. The source is public for reference only; see [LICENSE](LICENSE).
