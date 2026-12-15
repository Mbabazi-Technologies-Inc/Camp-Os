# Decision records

Short records of the major technical choices already made in CampFlow: the context, the
decision, and what follows from it. Each was written on 15 Dec 2026 from the code and
documents as they stand, so the dates are when a choice shows up in the repo, not when it was
discussed. Anything inferred is marked **(inference)**. See [`../ARCHITECTURE.md`](../ARCHITECTURE.md)
for how the pieces fit.

| # | Decision | Status |
|---|---|---|
| [0001](0001-supabase-rls-multi-tenancy.md) | One Supabase project; camps separated by Postgres RLS | Accepted |
| [0002](0002-drafts-only-never-send.md) | The app never sends email; approved replies become drafts | Accepted |
| [0003](0003-demo-mode-zero-env-vars.md) | Demo mode with zero environment variables | Accepted |
| [0004](0004-stripe-billing-trial-read-only.md) | Stripe for billing; in-app 30-day trial; read-only after | Accepted |
| [0005](0005-forward-to-inbox-vs-gmail-api.md) | Forward-to-inbox as the main intake; Gmail API stays optional | Accepted (forwarding not built) |
| [0006](0006-openai-single-call-kb-grounding.md) | One structured OpenAI call per email, grounded in the whole KB | Accepted |
| [0007](0007-local-sensitive-content-guard.md) | Local, deterministic guard before any model call | Proposed (PR #21) |
| [0008](0008-schema-sql-single-source.md) | `supabase/schema.sql` as the single, re-runnable source of truth | Accepted |

New decisions: copy the shape of an existing record (Status, Context, Decision,
Consequences), add a row above, and link the PR or issue.
