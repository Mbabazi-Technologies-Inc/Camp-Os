# Going live

Everything here needs an account, a payment or a decision, so a person does it. Do the
steps in order. Nothing is online until step 6.

1. **Database (Supabase).** Make a project in `ca-central-1` (Montreal). Run
   `supabase/schema.sql` in the SQL editor. It is safe to run again after every update.
   Move it to the Pro plan before a real camp's data goes in: the free plan has no
   automatic backups and pauses after a week without use.
   In Authentication: keep **Confirm email** on (it proves the address is theirs), set the
   shortest password to 8, set the Site URL to the app's address, and add
   `https://<app>/auth/confirm` to the redirect list. Set up your own email sender
   (SMTP): Supabase's built-in one is limited and meant for testing.
2. **AI (OpenAI).** Make a key with a monthly spending limit. Then paste several made-up
   emails of each kind, including group bookings, and read the replies: the live writer
   has only been tested with stand-in answers.
   OpenAI can keep misuse logs for up to 30 days. Turning that off (zero data retention)
   needs its sales team's approval, so don't promise it to a camp.
3. **Forwarded email (Postmark).** Receiving email needs its Pro plan or higher. Skip this
   while camps paste emails in. Make an inbound server, point an inbound domain's MX
   record at it, and set the webhook address shown in `.env.example`.
4. **Payments (Stripe).** Follow "Billing (Stripe)" in the README.
5. **Google (optional).** Calendar and Gmail need Google's approval before the public can
   connect them. Forwarding does not, so start without Gmail.
6. **Hosting (Vercel).** Add every variable in `.env.example`, including
   `NEXT_PUBLIC_SUPPORT_EMAIL`, then deploy. `vercel.json` runs the clean-up once a day.
7. **Legal.** A lawyer reviews `/privacy` and `/terms` before "Draft" comes off, and
   before the first real family's email goes in.

## Check before the first camp

- Sign up, confirm the email, reset the password.
- Invite a second person and send them the link from Settings. Check they join as staff and
  can't open the board page. Then sign up with another invited address without its link, and
  check that login gets no camp.
- Set up forwarding from a real Gmail inbox, and check **Confirm with Google** appears in
  Settings. It only does when Postmark reports the email as signed by Google.
- Forward an email in, approve the reply, and see it on **For your board**.
- Save two camp answers that are out of date: "Early bird: save $100 if paid by" a date last
  month, and one about last summer's sessions. Email in asking for each. The reply must not
  offer either as current; it should say the office will confirm.
- Make a second camp and check neither can see the other.
- Subscribe with a Stripe test card, cancel, then delete the test camp.

## Known limits

- Dates and times follow Toronto time (`lib/dates.ts`). Change this before selling to
  camps in another time zone.
- The private-email check looks for words and patterns in English, so it can miss some.
- One person can belong to one camp.
