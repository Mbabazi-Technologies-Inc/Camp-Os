# 0007. Local, deterministic guard before any model call

**Status:** Proposed. PR #21 (refs #12), in review.

## Context
Directors won't put a family's own health, payment or incident details into AI, but camps
publish general medication and EpiPen policies, so a keyword block would stop most routine
pre-season drafts (Research, 13 Dec). Using a model to decide would itself send the text to
a third party.

## Decision
- `lib/ai/sensitive.ts` scans subject, body and director instructions locally before the
  OpenAI call.
- Tier 1 (a person's own details: card/bank numbers, stated medical/incident facts, doses,
  a fixed always-sensitive list): code-written holding reply, high urgency, "Reply
  personally" task, no model call.
- Tier 2 (the same topics asked as policy questions): drafted, with a prompt note to answer
  only from the KB and never ask for private details.
- When unsure, tier 1.

## Consequences
- Children's details stay out of OpenAI for the cases the rules catch.
- Rule-based: eleven review rounds each found new phrasings that slipped through; it needs
  measuring on a labelled set of real anonymised parent emails from the pilot.
- Some policy questions will over-flag (e.g. "her inhaler"), costing a hand-written reply.
- Follow-ups: persist the flag (#18), badge (#17), routing contacts (#24).

## Added 31 Dec 2026 (#82)
A fourth kind, `hardship`: a family's own money troubles. Telling us ("I lost my job",
"we are on Ontario Works", an income) is tier 1. Asking whether fee help exists, or how to
apply, is drafted as usual. Proof-of-income words need a statement, because "Do I need to
send a Notice of Assessment?" is about the process. It is still words and patterns in
English, so some phrasings will slip through.

## Added 1 Jan 2027 (#82)
Research's softer wordings ("out of our budget", "down to one income") were added. Some count
only when the email also mentions the fee, and a group booking's budget doesn't count. To see
whether the list generalises, we wrote ten new made-up emails after adding Research's: it held
one. We added the gaps worth covering and wrote ten more: it held none. So treat this as a check
for known wordings, not as protection that catches most of these emails. Adding phrases also
starts to hold everyday emails. Measure on real anonymised emails before adding many more, and
weigh a broader rule (hold any request for a lower fee that also tells us something about the
family), which would hold more everyday emails too.
