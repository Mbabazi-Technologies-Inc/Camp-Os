# CampFlow Admin

An AI administrative assistant for camp directors - built so you can spend less time on
email and admin work, and more time with campers.

CampFlow never sends anything on your behalf. It triages incoming emails and drafts
replies grounded in your own camp knowledge base, but every reply waits for you to review,
edit, and approve it. Even with Gmail connected, approved replies land in your Gmail
**drafts** folder - the app has no send permission at all.

## Public website

The Mill Stream Bible Camp public website used to live in this repository. It now has its
own repository, `Mbabazi-Technologies-Inc/millstream-website`. This repository is only the
CampFlow camp-office app.

## Tech stack

- Next.js (App Router) + TypeScript
- Tailwind CSS, mobile-first, PWA-ready
- Supabase for auth and Postgres (camp workspaces with row-level security)
- OpenAI API for email triage, reply drafting, and follow-up task suggestions
- Gmail REST API (optional) for inbox sync and saving replies as Gmail drafts

## Features

- **Camp workspaces**: each camp is a shared workspace. Directors invite staff by email;
  the director sends each person their invite link, and they join when they sign up with it.
- **Dashboard**: time-of-day greeting, a "can't wait" briefing item, open counts,
  a quick-add task bar, and today's priorities. New camps get a setup checklist.
- **Email assistant**: paste an email (or sync Gmail) and the AI categorizes it by type
  and urgency, summarizes it, drafts a reply from the knowledge base, and suggests a
  follow-up task you can accept with one tap. Edit, regenerate with instructions, then
  approve or dismiss.
- **Gmail integration** (optional): connect the camp inbox in Settings. "Sync inbox"
  imports recent primary-inbox emails and triages them; approving a reply files it into
  the Gmail drafts folder in the right thread.
- **Google Calendar** (optional): a director connects the camp calendar in Settings.
  Confirmed retreat groups with dates become all-day events (inquiries and tentative holds
  don't; cancelling removes the event), and Home shows what's coming up.
- **Camp answers** (the knowledge base): rules, pickup times, packing lists, and policies - the only source
  of camp facts the AI may use. New camps can start from a 10-entry starter pack and
  edit the placeholders.
- **Tasks & reminders**, **campers/guardians/staff records** with search.

## Try it without any setup

Clone, install, run - no database, no API keys:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and press **Open the demo**. The app
runs on sample data for a made-up camp, Sample Pines (campers, staff, tasks, knowledge base, emails awaiting
review) held in memory, and a built-in stand-in writes the draft replies in place of
OpenAI. Everything is editable; it resets when the server restarts. A banner says so on
every screen, and `/setup` shows what to connect when you want to keep real records.

## Getting started

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create a Supabase project, then run `supabase/schema.sql` in the Supabase SQL editor.
   This creates the camp workspace model, all tables, triggers, and RLS policies.

3. Copy `.env.example` to `.env.local` and fill in the Supabase and OpenAI values.
   `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` are optional - without them the app works
   in manual paste mode and Settings shows how to enable Gmail.

   For Gmail: create OAuth 2.0 credentials in Google Cloud Console, enable the Gmail API,
   and add `<your-app-url>/api/gmail/callback` as an authorized redirect URI.
   For Google Calendar: enable the Google Calendar API on the same OAuth client and add
   `<your-app-url>/api/calendar/callback` as another redirect URI.

4. Run the dev server:

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000) - you'll land on the login page,
   where you can create an account (which creates your camp).

## Testing on your phone

**Option A - scan and go (no install).** Two terminals:

```bash
npm run dev:lan   # terminal 1 - serves the app on your Wi-Fi network
npm run phone     # terminal 2 - prints the address and a QR code
```

Scan the QR with your phone's **camera app**. It finds your computer's IP for you, warns
you if the dev server isn't running, and prints the Windows Firewall fix if you need it.
"Add to Home Screen" makes it behave like an installed app.

**Option B - Expo Go.** A native shell lives in `mobile/`:

```bash
npm run dev:lan        # terminal 1, project root

cd mobile              # terminal 2
npm install
npx expo start
```

Scan that QR with **Expo Go**. No IP configuration needed - the app derives the web
server's address from the host Expo served it from, and if that guess is wrong it shows a
screen where you type the address on the phone and it remembers it.

**Running in GitHub Codespaces?** `npm run phone` detects it and prints the public
forwarded address instead of a LAN one - just remember to set port 3000 to **Public** in
the PORTS tab first, or your phone gets a login page.

See [`mobile/README.md`](mobile/README.md) for troubleshooting (firewall, Codespaces,
tunnel mode, Expo Go version mismatches, Windows `node_modules` errors) and for building a
real App Store / Play Store app with `eas build`.

## Billing (Stripe)

One plan, billed monthly or yearly (amounts in `PLAN_PRICES` in `lib/billing.ts`), with a
30-day free trial that needs no card. Without
Stripe keys, `/settings/billing` says "Billing not configured" and nothing is limited.
To turn it on:

1. In Stripe, create a product with a recurring CA$79/month price and copy its
   `price_...` id into `STRIPE_PRICE_ID`. To change the price later, create a new price
   and update this env var.
   For yearly billing, add a recurring yearly price to the same product and put its id in
   `STRIPE_PRICE_ID_ANNUAL`; the billing page then offers both. Keep `PLAN_PRICES` in
   `lib/billing.ts` in step with the Stripe prices.
   For a founding-camp rate, create a coupon (for example an amount off, duration "once",
   max redemptions 10, applies to the yearly price) and a promotion code for it. Checkout
   accepts promotion codes.
2. Add a webhook endpoint at `<your-app-url>/api/stripe/webhook` for
   `checkout.session.completed`, `customer.subscription.updated` and
   `customer.subscription.deleted`; put its signing secret in `STRIPE_WEBHOOK_SECRET`.
3. Turn on the Customer Portal (Settings -> Billing -> Customer portal).
4. Set `STRIPE_SECRET_KEY` and `SUPABASE_SERVICE_ROLE_KEY` (server-only).

When a trial ends without an active subscription, the camp becomes read-only: nothing is
deleted, and billing and sign-out keep working.

## Going live

[docs/LAUNCH.md](docs/LAUNCH.md) lists every step, in order, and what each one needs.

## Checks

`npm run verify` runs everything CI runs: lint, typecheck, unit tests, build, the database
row-level-security tests (`npm run test:db`, needs PostgreSQL server binaries) and the
Playwright end-to-end tests in demo mode (`npm run test:e2e`; run
`npx playwright install chromium` once first). The launch plan lives in `SPEC.md`.

## Project structure

- `app/login` - sign in / sign up (signup auto-creates a camp or accepts an invite)
- `app/(app)` - authenticated app shell and feature pages: `dashboard`, `tasks`,
  `email-assistant`, `knowledge-base`, `people`, `settings`
- `app/api/gmail`, `app/api/calendar` - Google OAuth connect/callback routes
- `lib/google.ts` - shared Google OAuth; `lib/calendar.ts` - Calendar REST client;
  `lib/retreat-calendar.ts` - puts confirmed retreat groups on the camp calendar
- `lib/auth.ts` - `requireCamp()`: resolves the signed-in user's camp for every action
- `lib/ai/email.ts` - OpenAI triage + draft + suggested-task call (structured output)
- `lib/gmail.ts` / `lib/gmail-account.ts` - Gmail REST client and token refresh
- `lib/kb-starters.ts` - the knowledge base starter pack templates
- `supabase/schema.sql` - full database schema, triggers, and RLS policies
- `proxy.ts` - route protection (redirects signed-out users to `/login`)
