# 0002. The app never sends email; approved replies become drafts

**Status:** Accepted. Product rule in CLAUDE.md, SPEC.md and README; enforced by the code shape.

## Context
Directors are wary of AI writing to parents about their children. Camp-software guidance
quoted by Research ("AI makes drafts. Humans press send.") and the risk of a wrong fact in a
reply both point the same way: a person must read every reply before it goes out.

## Decision
- There is no send path anywhere. `email_drafts.status` moves only `pending → approved |
  dismissed`, by a person in the UI.
- For Gmail-sourced email, approval calls the Gmail `POST /drafts` endpoint with the thread
  id (`lib/gmail.ts` `createReplyDraft`). The app requests `gmail.readonly` +
  `gmail.compose` and never `gmail.send`.
- For pasted (and, later, forwarded) email, the director copies the reply out.
- No feature may add a send path (SPEC.md).

## Consequences
- The time saving stops at "draft ready": the director still presses send in their own mail
  client. That is the selling point, not a gap.
- `gmail.compose` itself would permit sending **(per Google's scope documentation)**; the
  guarantee is the code's, not the scope's. Public wording ("no send permission at all" in
  README) should say "never sends" (#27).
- Any member can approve today; who approved isn't recorded (#15).
