# 0008. `supabase/schema.sql` as the single, re-runnable source of truth

**Status:** Accepted. CLAUDE.md rule.

## Context
There is no migration tool in the repo, the founder applies database changes by hand in the
Supabase SQL editor, and agents must never apply hosted migrations (#15, #19).

## Decision
- One file holds the whole schema: tables, triggers, grants and policies. Changes are
  appended in a re-runnable form (`create … if not exists`, `add column if not exists`,
  `drop policy if exists` then `create policy`, guarded constraint adds).
- `npm run test:db` loads it, after `tests/db/supabase-shim.sql`, into a throwaway Postgres
  and runs the RLS tests, so CI proves the file applies cleanly and the policies hold.
- Elroy applies it to hosted projects.

## Consequences
- Re-running the file is how a hosted database catches up; nobody needs to track migration
  state.
- The file reads as history (later blocks redefine earlier policies), so the effective policy
  is the last one for each name; `docs/ARCHITECTURE.md` lists the effective rules.
- Destructive changes (dropping or renaming columns) need care to stay re-runnable.
