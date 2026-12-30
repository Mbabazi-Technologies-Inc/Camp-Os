import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeAndDraftEmail } from "../../lib/ai/email";
import { todayISODate } from "../../lib/dates";
import { prepareReply } from "../../lib/email-intake";
import { demoFrom } from "../../lib/demo/store";
import { DEMO_CAMP_ID } from "../../lib/demo/seed";

const db = { from: demoFrom } as unknown as Parameters<typeof prepareReply>[0];

// The app keeps one OpenAI client, and that client keeps the first `fetch` it saw.
// So the stand-in is made once and points at whichever test is running.
let calls: string[] = [];
let answer: () => Response = () => new Response("{}", { status: 500 });
const standInFetch = (async (_url: unknown, init?: { body?: unknown }) => {
  calls.push(String(init?.body));
  return answer();
}) as typeof fetch;

/** Runs with an OpenAI key set and the network replaced by `reply`. */
async function withAi<T>(reply: () => Response, run: (calls: string[]) => Promise<T>): Promise<T> {
  const realFetch = globalThis.fetch;
  const realKey = process.env.OPENAI_API_KEY;
  const realError = console.error;
  calls = [];
  answer = reply;
  process.env.OPENAI_API_KEY = "sk-test-not-real";
  console.error = () => {};
  globalThis.fetch = standInFetch;
  try {
    return await run(calls);
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
    if (realKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = realKey;
  }
}

test("when the AI can't answer, the email is still sorted and says why it's blank", async () => {
  await withAi(() => new Response("{}", { status: 400 }), async (calls) => {
    const fields = await prepareReply(db, DEMO_CAMP_ID, {
      originalEmail: "What time is pickup on Friday?", senderName: "Jo Lee", subject: "Pickup",
    });
    assert.equal(calls.length, 1);
    assert.equal(JSON.parse(calls[0]).model, "gpt-6-luna");
    assert.equal(JSON.parse(calls[0]).store, false, "OpenAI must not keep the email");
    assert.equal(fields.draft_problem, "failed");
    assert.equal(fields.ai_draft, null);
    assert.equal(fields.category, "pickup");
    assert.match(fields.ai_summary, /pickup on Friday/);
  });
});

// Whether the AI follows the rule needs the real one; docs/LAUNCH.md lists that check.
test("the AI gets today's date and is told not to offer a deadline that has passed", async () => {
  await withAi(() => new Response("{}", { status: 400 }), async (calls) => {
    await assert.rejects(
      analyzeAndDraftEmail({
        originalEmail: "Can we still get the early bird discount?",
        knowledgeBase: [{ category: "billing", title: "Early bird", content: "Save $100 if paid by November 30." }],
      })
    );
    const [system, user] = JSON.parse(calls[0]).messages;
    assert.match(user.content, new RegExp(`TODAY'S DATE: ${todayISODate()}`));
    assert.match(user.content, /Save \$100 if paid by November 30/);
    assert.match(system.content, /Compare every date, deadline and season in them with TODAY'S DATE/);
    assert.match(system.content, /If a deadline or date has passed.*don't offer it as current/);
    assert.match(system.content, /the office will confirm what applies now/);
  });
});

test("a private email never reaches the AI, however it arrives", async () => {
  await withAi(() => new Response("{}", { status: 400 }), async (calls) => {
    const fields = await prepareReply(db, DEMO_CAMP_ID, {
      originalEmail: "My daughter Lucy has a peanut allergy and carries an EpiPen.", senderName: "Ann", subject: null,
    });
    assert.deepEqual(calls, []);
    assert.deepEqual(fields.sensitive_kinds, ["medical"]);
    assert.match(fields.ai_draft!, /kitchen@samplepines\.example/);
    assert.doesNotMatch(fields.ai_draft!, /Lucy|peanut/);
  });
});
