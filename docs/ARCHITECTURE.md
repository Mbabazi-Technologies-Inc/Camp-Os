# CampFlow architecture

How CampFlow is built today, what is in review, and the path to the first paying camp.
Written 15 Dec 2026 from `main` at `8707cd7`, open PRs #11, #21 and #22, issues #12 to #30,
`SPEC.md`, `README.md` and `supabase/schema.sql`. Anything not read directly from those is
marked **(inference)**. Decision records live in [`docs/decisions/`](decisions/).

## Overview

CampFlow is a single Next.js (App Router, TypeScript) web app for camp directors and their
staff. Each camp is a workspace in one Supabase project: Supabase Auth signs people in, and
Postgres row-level security (RLS) keeps every camp's rows apart. Parent email comes in by
pasting it or by syncing a connected Gmail inbox; the server sends the email plus the camp's
own knowledge base to OpenAI, which returns a category, an urgency, a summary, a draft reply
and an optional follow-up task. A person at the camp edits and approves the draft. Approval
never sends anything: a Gmail-sourced reply is filed into the camp's Gmail **drafts** folder,
and a pasted one is copied out by hand. Billing is Stripe (30-day trial, no card, then
read-only until the camp subscribes). With no environment variables at all the app runs in
**demo mode** on in-memory sample data with a rule-based draft writer, which is how CI and
the e2e tests run. Beyond email, the app has tasks and routines, camper/guardian/staff
records, retreat-group bookings with Google Calendar sync, and staff chat.

## System diagram

```mermaid
flowchart LR
  subgraph People
    D[Director]
    S[Staff]
    P[Parent / guardian]
  end

  subgraph Vercel["Vercel (planned, #19)"]
    MW["proxy.ts<br/>session check"]
    APP["Next.js app<br/>server components +<br/>server actions"]
    API["Route handlers<br/>/api/gmail/*, /api/calendar/*,<br/>/api/stripe/webhook, /api/chat/notify"]
    GUARD["Sensitive-content guard<br/>lib/ai/sensitive.ts<br/>(PR #21, in review)"]
    AI["lib/ai/email.ts<br/>triage + draft"]
    DEMO["Demo mode<br/>lib/demo/* in-memory store<br/>lib/ai/offline.ts"]
  end

  subgraph Supabase["Supabase (planned ca-central-1)"]
    AUTH[Auth]
    PG[("Postgres + RLS<br/>user_camp_id(), is_camp_director()")]
  end

  OAI["OpenAI<br/>chat.completions<br/>default gpt-4o-mini"]
  GM["Gmail API<br/>gmail.readonly + gmail.compose"]
  GC["Google Calendar API<br/>calendar.events"]
  ST["Stripe<br/>Checkout, Portal, webhooks"]
  FWD["Inbound email provider<br/>Postmark / Resend<br/>(Milestone 2, #25, not built)"]

  D & S -->|browser / PWA / Expo shell| MW --> APP
  APP -->|anon key + user session| AUTH
  APP -->|RLS-scoped queries| PG
  APP --> GUARD --> AI
  AI -->|KB + email text| OAI
  APP -->|sync inbox, file reply drafts| GM
  APP -->|confirmed retreat groups| GC
  APP -->|create Checkout / Portal session| ST
  ST -->|signed webhook| API
  API -->|service-role key| PG
  P -.->|emails the camp inbox| GM
  P -.->|camp auto-forwards| FWD -.->|webhook| API
  APP -. no Supabase env vars .-> DEMO
```

Notes on the diagram:

- Two scheduled jobs (`vercel.json`, both need `CRON_SECRET`): `/api/cron/daily` creates the day's
  routine tasks for every camp and clears old private email text; `/api/cron/morning` tells people
  how many tasks they have. Routine tasks are also created when pages load, as a fallback. Gmail sync
  is a button (`syncGmailInbox`).
- Notifications (`lib/push.ts`) go out after a message, task or urgent forwarded email is saved. They
  never contain message text or email details. `push_targets()` in the database decides who may get one.
- The Supabase service-role key is used only on the server, through `lib/supabase/admin.ts`.
- The Expo shell in `mobile/` is a WebView of the same web app, not a separate client.

## Code map

| Path | What it is |
|---|---|
| `app/login`, `app/setup` | Sign in / sign up (creates or joins a camp); `/setup` shows which keys are configured (names only) |
| `app/(app)/*` | Signed-in app: `dashboard`, `email-assistant`, `knowledge-base`, `tasks`, `people`, `groups`, `chat`, `search`, `settings`, `settings/billing` |
| `app/api/*` | Google OAuth connect/callback for Gmail and Calendar, Stripe webhook, chat notifications |
| `proxy.ts`, `lib/supabase/middleware.ts` | Redirects signed-out users to `/login`; public paths are `/login`, `/auth`, `/setup`, `/api/stripe/webhook` |
| `lib/auth.ts` | `requireCamp()` (who is signed in, which camp, which role) and `requireWritableCamp()` (adds the billing read-only check) |
| `lib/ai/email.ts`, `lib/ai/offline.ts`, `lib/openai.ts` | OpenAI triage and draft call; offline stand-in when `OPENAI_API_KEY` is unset |
| `lib/gmail*.ts`, `lib/google.ts`, `lib/calendar*.ts`, `lib/retreat-calendar.ts` | Google REST clients and token refresh |
| `lib/billing.ts`, `lib/stripe/*`, `lib/supabase/admin.ts` | Billing rules (pure functions), Stripe client, webhook handler, service-role store |
| `lib/demo/*` | In-memory stand-in for the Supabase client surface the app uses |
| `lib/brand.ts` | The product name (working name) and brand colours, in one place |
| `supabase/schema.sql` | The whole database: tables, triggers, grants, RLS. Re-runnable |
| `tests/unit`, `tests/db`, `tests/e2e` | `node --test` unit tests, RLS tests on a throwaway Postgres, Playwright in demo mode |

## Data model

Every table is created in `supabase/schema.sql`. Two `security definer` helpers drive the
policies: `public.user_camp_id()` (the signed-in user's camp) and `public.is_camp_director()`.
"Member" below means any signed-in user whose profile belongs to that camp (director or
staff). All foreign keys to `camps` are `on delete cascade`.

| Table | What it holds | Read | Write |
|---|---|---|---|
| `camps` | One row per camp workspace: name, owner, billing (`subscription_status`, `trial_ends_at`, `stripe_customer_id`, `stripe_subscription_id`) | Members of that camp | Directors may update **only `name`** (column grant). Insert only by the signup trigger; billing columns only by the service role (Stripe webhook). No delete from the API |
| `profiles` | One row per user: `full_name`, `camp_id`, `role` (`director`/`staff`) | Own row and profiles in the same camp | Users may update only their own `full_name`. `camp_id` and `role` can't be changed from the API (prevents self-promotion and camp hopping) |
| `camp_invites` | Pending/accepted email invites to a camp, with the link's token | Directors only | Directors only (RLS `is_camp_director()`) |
| `tasks` | To-dos, optionally assigned to a staff record, from a routine, a retreat group or an email; checklist copy | Members | Members (`for all`) |
| `routines` | Recurring tasks sent to a person or team | Members | Directors only (RLS) |
| `knowledge_base` | Camp facts the AI may use: category, title, content | Members | Members (`for all`). PR #22 adds a director check in the import action only; making KB writes director-only in RLS is an open decision for Elroy (PR #22 note) |
| `guardians` | Parent/guardian contacts | Members | Members |
| `campers` | Camper records (name, cabin, age, guardian, notes) | Members | Members |
| `staff` | Staff records, team, season, `under_18`, `access_ends`, link to a login, daily status | Members | Members |
| `retreat_groups` | Off-season bookings, status, dates, Google event id | Members | Members |
| `email_drafts` | The original email (full body), sender, subject, `source` (`manual`/`gmail`), Gmail ids, AI category/urgency/summary/draft, edited draft, suggested task, `status` (`pending`/`approved`/`dismissed`) | Members | Members, including approve and delete. No record of who approved (#15) |
| `gmail_accounts` | One connected Gmail per camp: address, **access and refresh tokens**, expiry, last sync | Members, **including tokens** | Members (`for all`), so staff can connect/replace/remove it. Gap vs. SPEC rule; see #26 |
| `calendar_accounts` | One connected Google Calendar per camp, **tokens** | Members, including tokens | Insert/delete directors only (RLS); members may update only token/sync columns (column grant) |
| `channels` | Chat channels: standing, retreat group, summer, direct (`members` array) | Members; direct channels only their members | Members |
| `messages` | Chat messages, threads, announcements, linked task | Members who can see the channel | Insert by members as themselves into a visible channel; update only `task_id`; no delete (safeguarding) |
| `channel_reads` | Per-user last-read marker (no `camp_id`; scoped through the channel) | Own rows | Own rows, visible channels only |
| `message_reactions` | Reactions and announcement "Got it" acks (no `camp_id`; scoped through the message) | Anyone who can see the message | Own rows, visible messages only |

Notes:

- `channel_reads` and `message_reactions` have no `camp_id` column, unlike CLAUDE.md's
  "every table has `camp_id`" rule; they inherit isolation from the parent row's RLS.
- Cross-camp RLS tests exist for camps, profiles, campers, staff, retreat groups, routines,
  chat and calendar accounts. `email_drafts`, `guardians`, `knowledge_base`, `tasks`,
  `gmail_accounts` and `camp_invites` have no signed-in cross-camp case yet (#29).
- The signup trigger `handle_new_user` joins the invited camp (as the invite's role) when
  the sign-up carries that invite's token and address. An invited address without the token
  gets a login with no camp. Everyone else gets a new camp with a 30-day trial, as director.

## Main flows

### 1. Email intake

Two paths exist today; a third is specified but not built.

**Paste (works everywhere, including demo mode)**
1. A member opens `/email-assistant/new` and pastes the body, optionally sender name,
   sender email and subject.
2. `createEmailDraft` (`app/(app)/email-assistant/actions.ts`) calls
   `requireWritableCamp()` (signed in, has a camp, camp not read-only).
3. It loads the camp's whole knowledge base, runs triage and drafting (flows 2 and 3), and
   inserts an `email_drafts` row with `source = 'manual'`, `status = 'pending'`.

**Gmail sync (optional; restricted Google scopes)**
1. A member connects Gmail in Settings: `/api/gmail/connect` sets a CSRF `state` cookie and
   redirects to Google with `gmail.readonly` + `gmail.compose`, `access_type=offline`.
2. `/api/gmail/callback` checks `state`, exchanges the code, requires a refresh token, reads
   the address and upserts `gmail_accounts` (tokens included).
3. "Sync inbox" (`syncGmailInbox`) refreshes the token if it expires within 60 s, lists up to
   10 messages matching `in:inbox category:primary newer_than:7d`, skips ones already
   imported (`unique (camp_id, gmail_message_id)`), empty bodies and the camp's own address,
   extracts plain text (or tag-stripped HTML, max 20,000 chars), and triages/drafts each one.
   A message whose AI call fails is skipped and retried on the next sync.

**Forward-to-inbox (SPEC Milestone 2, #25, not built):** per-camp forwarding address,
`POST /api/inbound/email` verifying a shared secret, `source = 'forward'`. This is the
planned route around Google verification (see Deployment).

### 2. Classification and the sensitive-content guard

**On `main` today** there is no guard: every email body (up to 15,000 chars) goes to OpenAI
with the knowledge base. The model returns, through a strict JSON schema
(`response_format: json_schema`), one of `pickup | medical | behavior | billing | logistics
| general | other`, an urgency `low | medium | high | urgent`, a one-sentence summary, the
draft and an optional task. A malformed due date is nulled. Without an OpenAI key,
`lib/ai/offline.ts` applies keyword rules for category and urgency.

**In review: PR #21 (refs #12)** adds `lib/ai/sensitive.ts`, a local, deterministic scan of
subject, body and director instructions **before any model call**:

- **Tier 1, "Sensitive: handle personally"**: a person's own details. Luhn-checked card
  numbers and banking details always; medical/incident terms whenever a sentence states them
  rather than asks, or with a personal/event marker ("my son…", pronouns, a first name next
  to a verb, "I have", a time); doses always; police, abuse, assault, harassment, sent home,
  suspended, expelled always; a family's own money troubles (a lost job, Ontario Works, their
  income, a separation that affects the fee). Result: a code-written holding reply, high-or-higher urgency, a
  "Reply personally" task, and **no OpenAI call**.
- **Tier 2**: the same topics asked as a general policy question ("Do campers need an
  EpiPen?"). Drafted normally, with a prompt note to answer only from the knowledge base and
  never ask the family to email private details.
- When unsure it errs to tier 1. Eleven Codex review rounds each found new phrasings that
  slipped through; the PR's own conclusion is that it needs measuring against a labelled set
  of real (anonymised) parent emails once a pilot camp exists.
- Not yet: persisting the flag (#18), an inbox badge (#17), routing contacts in the holding
  reply (#24).

### 3. Drafting from the knowledge base

1. `fetchKnowledgeBase` reads all of the camp's entries (category, title, content), newest
   first.
2. `analyzeAndDraftEmail` builds one user message: today's date, the knowledge base
   (joined, **truncated at 12,000 chars**), sender name, subject, the email (truncated at
   15,000 chars) and any director instructions (2,000 chars). Sender email is not sent.
3. The system prompt says: ground every camp-specific fact only in the knowledge base; if the
   KB doesn't cover it, say the director will confirm; never invent facts; never send.
4. Model: `OPENAI_MODEL` or `gpt-4o-mini`. One call per email; no retrieval index or
   embeddings, so a large KB is cut off, not searched **(inference: camps with long KBs will
   lose the oldest entries from the prompt)**.
5. "Regenerate" (`regenerateDraft`) repeats the call with the director's instructions and
   resets the status to `pending`.

### 4. Approval to draft

1. The draft page (`/email-assistant/[id]`) shows the original, the AI summary and the
   editable draft. Save, approve or dismiss go through `saveEmailDraft`.
2. Status moves `pending → approved | dismissed`. **Any camp member can approve**: there is no
   director check in the action or in RLS, and no `approved_by`/`approved_at` (#15).
3. If the email came from Gmail, approval calls `createReplyDraft`: a `POST /drafts` to the
   Gmail API with `To`, `Re:` subject and the thread id. It never calls a send endpoint. If
   it fails, the approval stands and the director is told to copy the reply by hand.
4. For pasted email, the director copies the reply (copy button) into their own mail client.
5. "Accept task" turns the suggested task into a `tasks` row linked by `source_email_id`.

Caveat on "no send permission": the code has no send path, but Google's `gmail.compose`
scope itself allows sending as well as drafting **(per Google's scope documentation; not
something the code exercises)**. The README sentence "the app has no send permission at all"
should be read as "the app never sends"; worth correcting before the privacy page (#27).

### 5. Knowledge-base import from a FAQ page (PR #22, refs #13, in review)

1. A director opens `/knowledge-base/import` and pastes a URL (director check in the server
   action; staff see a note).
2. `checkImportUrl`: http/https only, standard ports, no credentials, no localhost,
   single-label, `.local`/`.internal` or private/loopback/link-local IP hosts.
3. `fetchFaqPage`: resolves DNS and refuses if any address is private (all IPv6 spellings);
   connects only to a checked address (no DNS rebinding); at most 3 redirects, each
   re-checked; 8 s total timeout; HTML only; stops at 1.5 MB.
4. `extractFaqEntries`: schema.org `FAQPage` JSON-LD first, then headings/summary/dt/
   accordion/bold questions, else headed sections; one linear-time pass; nav/header/footer/
   forms/scripts dropped; answers clipped to 1,500 chars; at most 60 entries;
   `guessCategory` by keyword.
5. The director reviews and ticks entries; nothing is saved until "Save to knowledge base";
   existing titles are skipped. Page text is never logged. Demo mode reads a bundled sample.
6. Next in line: handbook PDF import (#14).

### 6. Billing and trial

1. Signup creates the camp with `subscription_status = 'trialing'`,
   `trial_ends_at = now() + 30 days`. No card.
2. `/settings/billing` (directors only) shows status and days left. With Stripe not fully
   configured it says "Billing not configured" and nothing is gated.
3. "Subscribe" (`startCheckout`): monthly (`STRIPE_PRICE_ID`) or yearly
   (`STRIPE_PRICE_ID_ANNUAL`, optional); `client_reference_id` and metadata carry `camp_id`;
   promotion codes allowed; if more than ~49 h of trial remain, Stripe's `trial_end` is set to
   ours so subscribing early doesn't shorten the trial. One subscription per camp.
4. Stripe calls `POST /api/stripe/webhook`. The handler verifies the signature against the
   raw body, then handles `checkout.session.completed` (store customer and subscription ids;
   `active` if paid), `customer.subscription.updated` and `.deleted` (map Stripe status to
   `trialing | active | past_due | canceled`), writing through the service-role client.
   Stripe ids are format-checked before going into a filter; an update never overwrites a
   camp that has moved to a different subscription. Unknown events get 200; handler errors
   get 500 so Stripe retries.
5. `billingState()`: read-only when the trial has ended and the camp is neither `active` nor
   trialing with a live subscription. `requireWritableCamp()` then redirects writes to
   `/settings/billing?locked=1`. Data is never deleted; billing and sign-out keep working.
6. "Manage billing" opens the Stripe Customer Portal.
7. Prices shown in the app are `PLAN_PRICES` in `lib/billing.ts` (CA$79/month, CA$790/year)
   and must match Stripe. PR #11 hides the yearly price when no yearly price id is set. The
   revenue plan lists CAD $99/$990 as a price to test, so the launch price is still Elroy's
   decision (#28).

### 7. Onboarding a new camp

1. Director signs up at `/login` (email, password ≥ 6 chars, name, camp name). Supabase Auth
   creates the user; `handle_new_user` creates the camp and the director profile. If Supabase
   email confirmation is on, they confirm first, then sign in.
2. Dashboard setup checklist (already on `main`): name the camp, add knowledge (one-click
   10-entry starter pack from `lib/kb-starters.ts`, with `[PLACEHOLDERS]` to edit), try the
   email assistant.
3. Optional: connect Gmail and Google Calendar in Settings; invite staff by email (they join
   automatically when they sign up with that address).
4. Planned: a first-run checklist that ticks itself from data and times "first draft
   approved" (#23), FAQ import (#22), registration-portal URL (#16).

## Security and privacy

**Tenant isolation**
- Every camp-owned table has RLS on, with policies keyed to `public.user_camp_id()`.
  Director-only writes use `public.is_camp_director()` in the policy for camp settings,
  invites, routines and calendar connect/disconnect.
- Column grants stop privilege escalation: profiles can change only `full_name`, camps only
  `name`, messages only `task_id`, calendar accounts only token/sync columns.
- `tests/db/rls.test.sql` runs the real schema on a throwaway Postgres in CI and checks camp A
  vs. camp B, staff vs. director, and signed-out access. Gaps: #29.
- Known gaps: Gmail tokens member-readable and Gmail connection writable by staff (#26);
  any member can approve or delete email drafts (#15 covers the audit trail, not the role).
- Joining a camp takes the invite link's token and the invited address. A login that already
  exists joins through `accept_invite`, from a page that first makes the person choose a new
  password, which shuts out anyone who registered their address before them.

**Service-role key**
- `SUPABASE_SERVICE_ROLE_KEY` is read only in `lib/supabase/admin.ts`, which imports
  `server-only`, and is used only by the Stripe webhook route. It is never `NEXT_PUBLIC_*`.
  `lib/stripe/client.ts` is also `server-only`; `lib/openai.ts` is server-only by convention
  (comment), not by the `server-only` import **(small hardening item)**.

**What is sent to OpenAI** (`lib/ai/email.ts`)
- Sent: today's date, the camp's knowledge base (up to 12,000 chars), sender **name**,
  subject, the email body (up to 15,000 chars), director instructions (up to 2,000 chars).
- Not sent: sender email address, camper/guardian/staff records, tasks, chat, tokens,
  billing data. Nothing else in the app calls OpenAI.
- With PR #21 merged: tier-1 emails are not sent at all.
- Retention at OpenAI: issue #18 cites Research that OpenAI keeps API inputs up to 30 days by
  default. No zero-retention arrangement is recorded in the repo.

**Logging**
- Rule (CLAUDE.md, SPEC.md): never log email bodies or camper/guardian records.
- The only `console.error` calls outside demo code log error messages from Stripe Checkout,
  the portal and the webhook; none logs a body or a record. PR #22 never logs page text.
- Gmail/Google error messages include the API's response text in thrown errors; these are
  caught and not logged today **(keep it that way: they could echo message content)**.

**Data retention**
- Nothing is deleted automatically. `email_drafts.original_email` keeps the full body
  indefinitely; chat messages are never deleted by design (safeguarding).
- Deleting a camp row would cascade to all its data, but no code path deletes a camp
  (directors can't under RLS). Account deletion: #30. Optional auto-delete of tier-1 bodies:
  #18.
- Gmail disconnect deletes the token row; already-imported emails stay.

**Other**
- Google OAuth uses a random `state` cookie (httpOnly, 10 min) on both connections.
- Checkout and portal return URLs are built from `x-forwarded-host`/`host` headers
  **(inference: fine behind Vercel; pin to a configured app URL if hosted elsewhere)**.
- `Camp-Os` is a public repository (company brief): never commit keys or customer data.

## Deployment

**Environments**

| Environment | Where | Data | Notes |
|---|---|---|---|
| Demo / CI | `npm run dev`, GitHub Actions (`.github/workflows/ci.yml`), Playwright | In-memory sample data, offline drafts | Zero env vars. CI runs lint, typecheck, unit, build, `test:db`, e2e on every PR and on `main` |
| Local with keys | `.env.local` | A Supabase project of the developer's | `/setup` shows what's configured |
| Production | Vercel + Supabase, **not created yet** (#19) | Real camps | SPEC: Supabase in `ca-central-1`. Engineering 12 Dec found no CampFlow project in the company Vercel or Supabase accounts (#19) |

No `vercel.json`; `.vercelignore` excludes `mobile`, `.next`, `node_modules` and `.env*`.
No preview/staging Supabase project is described anywhere **(inference: Vercel preview
deploys would need their own Supabase project or should run in demo mode)**.

**Environment variables (names only)**

| Name | Needed for | Exposure |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Leaving demo mode | Public (browser) |
| `SUPABASE_SERVICE_ROLE_KEY` | Stripe webhook | Server only |
| `OPENAI_API_KEY`, `OPENAI_MODEL` (optional) | Real drafts | Server only |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Gmail and Calendar (optional) | Server only |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` | Billing on | Server only |
| `STRIPE_PRICE_ID_ANNUAL` | Yearly plan (optional) | Server only |
| `NEXT_PUBLIC_PRODUCT_NAME`, `NEXT_PUBLIC_SUPPORT_EMAIL`, `NEXT_PUBLIC_WEBSITE_URL` | Brand (optional; baked in at build) | Public |
| Planned, Milestone 2 (#25) | Inbound domain and shared secret | Server only |

Billing turns on only when all of the Stripe secret, price, webhook secret, service-role key
and Supabase vars are set (`isStripeConfigured()`).

**Production deploy checklist (for #19; human steps are Elroy's, agents don't do them)**

Issue #19 says Elroy creates the accounts, applies the schema and sets env vars, and
Engineering then writes a checklist and smoke test. This is that checklist, drawn from
SPEC.md "Human-only steps", README and the code:

1. Decide hosting plans (Finance: about US$45/month for Vercel Pro + Supabase Pro). SPEC:
   Hobby is fine for the pilot; Pro before charging.
2. Supabase (company organization): create the CampFlow project in `ca-central-1`; run
   `supabase/schema.sql` in the SQL editor; Auth → keep **email confirmation on**; set the
   site URL and redirect URLs to the production domain.
3. Vercel (company team): import `Mbabazi-Technologies-Inc/Camp-Os` (the repo moved on
   14 Nov; reconnect if an old project points at the personal account); production branch
   `main`.
4. Set env vars in Vercel production (names above). Start with Supabase + OpenAI; add
   Google and Stripe when ready.
5. OpenAI: a company-owned key with a monthly spend limit set in the OpenAI dashboard until
   #20 lands.
6. Stripe (#28): account in the corporation's name, product and price(s), webhook endpoint
   `<prod-url>/api/stripe/webhook` with the three events, Customer Portal on. Test mode first.
7. Google (optional for pilot): OAuth client with redirect URIs `<prod-url>/api/gmail/callback`
   and `<prod-url>/api/calendar/callback`; keep the consent screen in Testing with the pilot
   camp's account added as a test user (see risk below).
8. Smoke test on the production URL:
   - `/setup` shows Supabase and OpenAI configured; no demo banner.
   - Sign up a new camp → dashboard; a second signup creates a separate camp that can't see
     the first.
   - Add the starter pack; paste a test email (made-up content, no real family data) → draft
     appears; approve → status approved.
   - Invite a staff address; sign up with it → joins as staff; staff see "Only directors can manage billing".
   - Stripe test mode, new camp mid-trial: subscribe → webhook 200 → status stays
     `trialing` with `stripe_customer_id` and `stripe_subscription_id` set (Checkout keeps
     the remaining trial; see flow 6). Cancel in the portal → `canceled`.
   - Stripe test mode, a camp whose trial has under ~49 h left (or has ended): subscribe →
     paid → status `active`.
   - If Gmail is connected: sync → emails appear; approve → reply in Gmail Drafts, not Sent.
9. Record the production URL, plan choices and date in #19.

**Google app-verification risk and the Milestone 2 alternative**
- `gmail.readonly` and `gmail.compose` are restricted scopes. SPEC.md: they need Google
  verification **plus a CASA security assessment** before the app is public, and the
  paperwork is out of scope. `calendar.events` is a separate, narrower scope.
- **(Inference, from Google's published policy)** Until verified, the OAuth app can stay in
  "Testing" with a capped list of named test users and an "unverified app" warning; that is
  workable for Mill Stream and a few pilot camps, not for self-serve signups.
- Alternative (SPEC Milestone 2, #25): each camp auto-forwards its inbox to a CampFlow address;
  an inbound-email provider (Postmark, or Resend) posts it to `/api/inbound/email`. No Google
  scopes needed. Trade-off: replies are copied out by hand rather than landing in Gmail
  Drafts, since there is no mailbox access.
- Paste mode always works and needs nothing.

## Gaps and risks for launch (ranked)

| # | Risk | Why it matters | Issue |
|---|---|---|---|
| 1 | **No production environment, and Stripe isn't live** | No camp can sign up, trial or pay. Blocked on Elroy (accounts, plans, env vars, price) | #19, #28 |
| 2 | **No scalable email intake** | Gmail sync needs Google verification + CASA to go beyond test users; forward-to-inbox isn't built. Without either, camps paste every email | #25 |
| 3 | **Children's details reach OpenAI on `main`; no privacy policy** | Without the guard every email body is sent to a third party; directors and boards will ask. No `/privacy` or `/terms` page | PR #21 (#12), #27, #18 |
| 4 | **Google tokens member-readable; staff can repoint Gmail** | Any staff login can read the camp's inbox tokens or connect a different inbox. Contradicts SPEC's director-only rule | #26 |
| 5 | **No AI cost cap or rate limit** | One busy inbox (or a loop of regenerate) can exceed a camp's CA$79 | #20 (SPEC M3 also asks for a per-day limit) |
| 6 | No approval audit trail; any member can approve | A director can't show a board who approved what | #15 |
| 7 | No account deletion or retention rule | Families' email bodies are kept forever; a leaving camp can't delete its data | #30, #18 |
| 8 | Deterministic sensitive guard misses phrasings | Each review round found new misses; needs a labelled set from the pilot | PR #21 follow-up |
| 9 | Missing cross-camp RLS tests on email/guardian/KB/task tables | Isolation of the most sensitive tables is asserted only for signed-out users | #29 |
| 10 | KB truncated at 12,000 chars; no retrieval | Camps with long handbooks (after #14) will lose entries from the prompt **(inference)** | none yet; revisit after #14 |
| 11 | Open decisions for Elroy | Launch price (code CA$79 vs. plan CAD $99); KB writes director-only in RLS (PR #22) | #28, PR #22 |

## Critical path to the first paying camp

Today: billing, demo mode, paste and Gmail intake and drafting are merged; the guard (#21),
FAQ import (#22) and the yearly-price fix (#11) are in review; nothing is deployed.

```mermaid
flowchart TD
  A["1. Elroy reviews and merges<br/>PR #21 guard, PR #11, PR #22"] --> C
  B["2. Elroy: production accounts<br/>Supabase ca-central-1, Vercel, OpenAI key<br/>#19"] --> C
  B2["3. Elroy: Stripe live + launch price<br/>#28"] --> F
  C["4. Engineering: smoke test on prod<br/>(checklist above)"] --> D
  E["5. Engineering before real family data:<br/>#26 tokens/director-only, #27 privacy draft,<br/>#20 cost cap, #29 RLS tests"] --> D
  D["6. Pilot: Mill Stream on production<br/>paste mode, or Gmail as a Google test user"] --> F
  F["7. First outside camp: trial → Subscribe<br/>(Checkout → webhook;<br/>active once the trial ends)"]
  G["8. In parallel for camps 2+:<br/>#25 forward-to-inbox, #23 first-run checklist,<br/>#15 approval log, #16 portal URL"] -.-> F
```

1. **Merge what's in review** (Elroy): PR #21 first (it changes what leaves the app), then
   #11 and #22. Decide the KB-RLS question on #22.
2. **Production accounts** (Elroy, #19): Supabase project in `ca-central-1` with the schema,
   Vercel project on the company team, OpenAI key with a spend limit, env vars.
3. **Stripe live** (Elroy, #28): account in the company's name, launch price, webhook, portal.
4. **Smoke test** (Engineering) on the production URL with the checklist above.
5. **Before any real family's email goes in** (Engineering): #26 (tokens and director-only
   Gmail), #27 (privacy/terms drafts, then legal review), #20 (cost cap), #29 (RLS tests).
   **(Inference)** #26 and #29 are only needed before Gmail is connected / before a second
   camp's data shares the project; #27 is needed before any outside camp.
6. **Pilot** at Mill Stream on production for two weeks (revenue plan), using paste mode or
   Gmail with the camp's account as a Google test user. Collect a labelled, anonymised email
   set for the guard.
7. **First outside camp**: trial, then Subscribe in `/settings/billing` → Checkout → webhook.
   Subscribing mid-trial keeps the trial (status stays `trialing` with a subscription);
   Stripe charges, and the camp turns `active`, when the trial ends.
8. **In parallel, for camps 2 to 10**: #25 forward-to-inbox (removes the Google ceiling),
   #23 first-run checklist, #15 approval log, #16 registration-portal URL, #14 PDF import,
   #17, #18, #24, #30.

The two items only Elroy can unblock (steps 2 and 3) are the whole critical path until they
are done; everything Engineering can do in parallel is listed in step 5 and step 8.
