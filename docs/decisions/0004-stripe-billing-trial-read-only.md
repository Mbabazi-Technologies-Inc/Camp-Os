# 0004. Stripe for billing; in-app 30-day trial; read-only after

**Status:** Accepted. Milestone 1, PR #7; yearly plan and promotion codes in PR #10; PR #11 in review.

## Context
One plan per camp, a 30-day free trial with no card, and a price the founder can change
without a code change (SPEC.md Milestone 1).

## Decision
- The trial is the app's, not Stripe's: `handle_new_user` sets `trial_ends_at = now() + 30
  days`. Billing columns on `camps` are writable only by the service role.
- Stripe Checkout (subscription mode) to subscribe, the Customer Portal to manage, and a
  signed webhook (`checkout.session.completed`, `customer.subscription.updated`,
  `.deleted`) to update the camp. The handler is pure and tested against recorded fixtures.
- Price ids come from env vars (`STRIPE_PRICE_ID`, optional `STRIPE_PRICE_ID_ANNUAL`);
  displayed amounts from `PLAN_PRICES` in `lib/billing.ts`.
- Subscribing early keeps the remaining trial (Stripe `trial_end` set to ours when > ~49 h).
- After the trial, a camp that isn't paying is read-only: `requireWritableCamp()` refuses
  writes; data is never deleted; billing and sign-out keep working.

## Consequences
- No card friction at signup; conversion happens at day 30.
- `PLAN_PRICES` and Stripe must be kept in step by hand; the launch price is still open
  (#28).
- Read-only is enforced in server actions, not RLS **(inference: a member could still write
  through the Supabase API with their session after the trial; low risk, since it's their
  own camp's data)**.
- Stripe isn't live yet (#28).
