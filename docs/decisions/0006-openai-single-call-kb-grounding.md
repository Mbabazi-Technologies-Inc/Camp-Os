# 0006. One structured OpenAI call per email, grounded in the whole KB

**Status:** Accepted. `lib/ai/email.ts` since PR #1.

## Context
A draft must use only the camp's own facts, and the app needs a category, urgency, summary,
draft and optional task in one predictable shape.

## Decision
- One `chat.completions` call per email (and per regenerate) with a strict JSON schema
  (`response_format: json_schema`). Model `OPENAI_MODEL`, default `gpt-4o-mini`.
- The whole knowledge base is put in the prompt (truncated at 12,000 chars), with a system
  prompt that forbids inventing camp-specific facts and tells the model it never sends.
- Sender email address and camper/guardian records are not sent.

## Consequences
- Simple and cheap; no embeddings or retrieval index to secure or keep in sync.
- Large knowledge bases are cut off rather than searched **(inference: revisit once PDF
  import, #14, makes long KBs common)**.
- Every email body leaves the app for OpenAI unless the guard (0007) stops it.
- No per-camp usage cap yet (#20).
