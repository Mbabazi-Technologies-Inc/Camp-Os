# 0003. Demo mode with zero environment variables

**Status:** Accepted. Added in PR #3; a CLAUDE.md rule.

## Context
Directors should be able to try the product before any account exists (the revenue plan
uses the demo for outreach), and CI and agents need to run the whole app without secrets.

## Decision
- When `NEXT_PUBLIC_SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_ANON_KEY` are unset,
  `lib/supabase/server.ts` returns `createDemoClient()`: an in-memory store (`lib/demo/*`)
  that mimics only the Supabase client surface the app uses, seeded with sample camp data.
  A cookie stands in for the session so the login screen is still part of the walkthrough.
- Without `OPENAI_API_KEY`, `lib/ai/offline.ts` writes drafts by keyword rules, quoting only
  knowledge-base entries that overlap the email.
- Without Stripe keys, billing says "Billing not configured" and nothing is gated. Without
  Google keys, Settings explains how to enable Gmail/Calendar.
- CI builds and runs the e2e suite in demo mode.

## Consequences
- Every new query may need support in `lib/demo/*`; this is part of the definition of done.
- Demo data resets on server restart and isn't shared between server instances.
- A production deploy missing the Supabase variables would silently serve the demo rather
  than fail **(inference)**; the deploy smoke test checks for the demo banner.
