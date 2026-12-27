# 0001. One Supabase project; camps separated by Postgres RLS

**Status:** Accepted. In `supabase/schema.sql` since the camp-workspace schema (v2); hardened in PR #6.

## Context
CampFlow serves many camps, each with children's and families' data. A small team (one
founder plus agents) can't run a database per camp. Supabase gives Auth and Postgres with a
client that can be called from server components with the signed-in user's session.

## Decision
- All camps share one Supabase project. Every camp-owned row carries `camp_id`, and every
  table has RLS on, with policies keyed to `public.user_camp_id()`.
- Director-only writes are enforced in the policy with `public.is_camp_director()`, not only
  in server actions (CLAUDE.md, SPEC.md).
- Privilege escalation is closed with column grants: users change only `profiles.full_name`,
  directors only `camps.name`; `camp_id`, `role` and billing columns can't be written from
  the API. Camps and profiles are created only by the `handle_new_user` trigger.
- `tests/db/rls.test.sql` runs the real schema on a throwaway Postgres in CI and must gain a
  cross-camp case for every new table or policy.

## Consequences
- Isolation lives in one place (the database), so a missing `.eq("camp_id", …)` in app code
  doesn't leak data. App code still filters by `camp_id` for clarity.
- A wrong policy is a cross-tenant leak, so tests matter: some tables still lack signed-in
  cross-camp cases (#29), and Gmail tokens are member-readable with staff-writable Gmail
  connections (#26).
- One user belongs to one camp (`profiles.camp_id`); multiple camps per user is out of scope
  (SPEC.md).
- Code that must bypass RLS (the Stripe webhook) uses the service-role key, server-only.
