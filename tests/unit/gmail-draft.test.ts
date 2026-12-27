import assert from "node:assert/strict";
import { test } from "node:test";
import { createReplyDraft } from "@/lib/gmail";

test("a line break in an email's subject or address can't add a hidden recipient", async (t) => {
  let sent = "";
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    sent = Buffer.from(JSON.parse(String(init.body)).message.raw, "base64url").toString("utf8");
    return Response.json({ id: "draft" });
  });
  await createReplyDraft("token", { threadId: "t", to: "a@example.com\r\nBcc: x@example.com", subject: "Hi\nBcc: y@example.com", body: "Hello" });
  const headers = sent.split("\r\n\r\n")[0];
  assert.doesNotMatch(headers, /^Bcc:/im);
  assert.match(headers, /^To: a@example\.com /m);
});
