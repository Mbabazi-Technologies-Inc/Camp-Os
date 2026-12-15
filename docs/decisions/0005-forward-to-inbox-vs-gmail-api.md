# 0005. Forward-to-inbox as the main intake; Gmail API stays optional

**Status:** Accepted in SPEC.md (Milestone 2). Gmail API sync is built; forwarding is not (#25).

## Context
Gmail sync (`lib/gmail.ts`) reads the inbox and files reply drafts using `gmail.readonly` and
`gmail.compose`, which are restricted scopes. Using them for the public needs Google app
verification plus a CASA security assessment (SPEC.md), which is out of scope for launch.

## Decision
- Keep Gmail sync as an optional connection (works for a capped set of Google test users
  **(inference from Google's policy)**).
- Build forward-to-inbox as the intake that scales: each camp gets
  `<camp-slug>-<6 random chars>@<INBOUND_DOMAIN>`; the camp auto-forwards its inbox; an
  inbound-email provider (Postmark JSON first, parser isolated so Resend can replace it) posts
  to `/api/inbound/email`, which verifies a shared secret and creates an `email_drafts` row
  with `source = 'forward'`.
- Paste mode stays as the zero-setup fallback.

## Consequences
- No Google review on the launch path.
- Forwarded email has no mailbox access, so approved replies are copied out rather than
  landing in Gmail Drafts.
- New moving parts: an inbound domain and DNS (human step), a public webhook route, and a
  shared secret.
- Gmail verification can be revisited once there is revenue to justify CASA.
