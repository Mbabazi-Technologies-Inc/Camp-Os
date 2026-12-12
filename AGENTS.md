# CampFlow

AI admin assistant for camp directors: triages parent emails, drafts replies from the
camp's knowledge base, and tracks tasks and people. Next.js (App Router) + TypeScript,
Supabase (auth + Postgres with RLS), OpenAI. Product plan and milestones: `SPEC.md`.

## Commands

- `npm run dev`: runs with no keys in **demo mode** (in-memory sample data, offline draft writer)
- `npm run verify`: lint + typecheck + unit tests + build + DB tests + e2e. Must pass before any PR
- `npm run test:unit`: `node --test` (via tsx) over `tests/unit/*.test.ts`, e.g. the Stripe
  webhook handler against event fixtures in `tests/unit/fixtures/stripe`
- `npm run test:db`: throwaway Postgres + `tests/db/supabase-shim.sql` + `supabase/schema.sql`,
  then `tests/db/*.test.sql`. Needs Postgres server binaries (`initdb`)
- `npm run test:e2e`: Playwright against `next start` in demo mode (run `npm run build` first).
  `PW_CHANNEL=chrome` uses an installed Chrome

## Rules

- IMPORTANT: The app never sends email. Approved replies become drafts only.
- Every table has `camp_id` + RLS via `public.user_camp_id()`. Director-only writes use
  `public.is_camp_director()` in the policy, not just a check in the server action.
  Add a cross-camp case to `tests/db/rls.test.sql` for every new table or policy.
- `supabase/schema.sql` is the single source of truth for the database; keep it re-runnable.
- Demo mode must keep working with zero env vars: `lib/demo/*` mimics the Supabase
  client surface the app uses, so new queries may need support added there.
- The service-role key is server-only (route handlers, webhooks). Never import it into
  client components or expose it via `NEXT_PUBLIC_*`.
- Don't log email bodies or camper/guardian records.
- The product name is a working name: it lives only in `lib/brand.ts` (use `brand.name`).
  `tests/unit/brand.test.ts` fails if it, or "Mill Stream", is hard-coded elsewhere in
  `app/`, `components/` or `lib/` (demo data in `lib/demo/` may say Mill Stream).
- Work on a feature branch (`claude/*` for Claude Code, `codex/*` for Codex) and open a
  draft PR. Never push to `main`; only the founder merges.
- Commits carry the founder's GitHub identity. Don't add AI co-author or session trailers.

## Working as a team (Claude Code and Codex)

- Every PR links the GitHub issue it addresses (`Refs #N`) and says how it was tested.
- Each agent reviews the other's PRs. Valid review findings are fixed on the same branch
  before the PR is marked ready; reply to each finding saying fixed or why not.
- A PR is ready for the founder only when `npm run verify` passes and review findings are
  resolved.
