import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareReply } from "../../lib/email-intake";
import { demoFrom } from "../../lib/demo/store";
import { DEMO_CAMP_ID } from "../../lib/demo/seed";

const db = { from: demoFrom } as unknown as Parameters<typeof prepareReply>[0];

/** Runs with an OpenAI key set and the network replaced by `answer`. */
async function withAi<T>(answer: () => Response, run: (calls: string[]) => Promise<T>): Promise<T> {
  const realFetch = globalThis.fetch;
  const realKey = process.env.OPENAI_API_KEY;
  const realError = console.error;
  const calls: string[] = [];
  process.env.OPENAI_API_KEY = "sk-test-not-real";
  console.error = () => {};
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    calls.push(String(init?.body));
    return answer();
  }) as typeof fetch;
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
