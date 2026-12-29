import assert from "node:assert/strict";
import { test } from "node:test";
import { copiedMessage, senderLine } from "@/lib/email-sender";

const none = { sender_name: null, sender_email: null, subject: null };

test("the sender line shows the name and the address", () => {
  assert.equal(senderLine({ sender_name: "Ann Wu", sender_email: "ann@example.com" }), "Ann Wu, ann@example.com");
  assert.equal(senderLine({ sender_name: null, sender_email: "ann@example.com" }), "ann@example.com");
  assert.equal(senderLine({ sender_name: "ann@example.com", sender_email: "ann@example.com" }), "ann@example.com");
  assert.equal(senderLine({ sender_name: " ", sender_email: null }), null);
});

test("a copied reply names who it's for, or the subject when nobody was saved", () => {
  assert.equal(
    copiedMessage({ ...none, sender_name: "Ann Wu", sender_email: "ann@example.com", subject: "Peanuts" }),
    "Copied. Paste it into your reply to Ann Wu, ann@example.com"
  );
  assert.equal(copiedMessage({ ...none, sender_name: "Ann Wu", subject: "Peanuts" }), "Copied. Paste it into your reply to Ann Wu");
  assert.equal(copiedMessage({ ...none, subject: "Peanuts" }), 'Copied. Paste it into your reply about "Peanuts"');
  assert.match(copiedMessage(none), /the email you just checked/);
});
