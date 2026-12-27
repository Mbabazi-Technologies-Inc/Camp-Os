import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeOffline } from "../../lib/ai/offline";
import { buildSeed, DEMO_CAMP_NAME } from "../../lib/demo/seed";
import type { KnowledgeSnippet } from "../../lib/ai/email";

// The questions a camp director is most likely to try in a live demo.
const knowledgeBase = buildSeed().knowledge_base as unknown as KnowledgeSnippet[];
const HOLDING = /let me confirm the specifics/;

function draftFor(originalEmail: string, subject = "") {
  return analyzeOffline({ originalEmail, subject, senderName: "Karen Lee", knowledgeBase });
}

const ANSWERED: [string, string, RegExp][] = [
  ["sign-in time", "Hi, what time is sign-in on Sunday for the first week? We're driving up from Toronto.", /2:00 and 4:00 PM/],
  ["check-in wording", "When can we check in on the first day?", /2:00 and 4:00 PM/],
  ["bunk request", "Can my daughter Lily share a cabin with her friend Emma Ross in week 2?", /request one friend/],
  ["balance and instalments", "When is the balance due for our registration, and can we pay in instalments?", /due June 1/],
  ["refund", "We may need to cancel our son's week in July. What is your refund policy?", /full refund less/],
  ["phone", "Can my son bring his phone to camp? He gets anxious without it.", /screen-free/],
  ["allergy", "My daughter has a peanut allergy and carries an EpiPen. What do you need from us about her medication?", /camp nurse/],
  ["packing", "What should we pack for camp? Is there a packing list you can send?", /Sleeping bag/],
  ["rental", "Our church youth group would like to book the lodge for a weekend in March, about 45 people. What are your rates?", /\$95 per person/],
  ["early pickup", "Could I pick her up early on Friday for a dentist appointment?", /at least two hours ahead/],
];

for (const [name, email, expected] of ANSWERED) {
  test(`offline draft answers: ${name}`, () => {
    const { draft } = draftFor(email);
    assert.match(draft, expected);
    assert.doesNotMatch(draft, HOLDING);
  });
}

test("offline draft answers both halves of a two-part question", () => {
  const { draft } = draftFor("Is there a sibling discount and when does registration open?");
  assert.match(draft, /10% off/);
  assert.match(draft, /first Monday in February/);
});

for (const email of [
  "Do you offer horseback riding, and what does it cost?",
  "Is there wifi for parents during the visit?",
  "Will Lily be able to swim every day? I feel she needs it.",
  "Do you have a vegan menu?",
]) {
  test(`offline draft does not guess: ${email}`, () => {
    assert.match(draftFor(email).draft, HOLDING);
  });
}

test("the summary is the sender's question, not the small talk after it", () => {
  const { summary } = draftFor("Hi, what time is sign-in on Sunday? We're driving up from Toronto. Thanks, Karen");
  assert.equal(summary, "What time is sign-in on Sunday?");
  assert.equal(draftFor("Hi there,\n\nEli lost his jacket. Thanks").summary, "Eli lost his jacket.");
});

test("categories match whole words only", () => {
  assert.equal(draftFor("Will the lake be open? I feel excited.").category, "general");
});

test("the demo camp is made up and never names a real camp", () => {
  assert.doesNotMatch(JSON.stringify(buildSeed()), /mill[\s_-]?stream/i);
  assert.match(DEMO_CAMP_NAME, /sample/i);
});

test("the registration link goes in payment replies, not in group or arrival ones", () => {
  const registrationPortalUrl = "https://register.samplepines.example";
  const draft = (originalEmail: string) => analyzeOffline({ originalEmail, knowledgeBase, registrationPortalUrl }).draft;
  assert.match(draft("When is the balance due?"), /register\.samplepines\.example/);
  assert.doesNotMatch(draft("Could our youth group book the lodge March 12 to 14, and is there a deposit?"), /register\./);
  assert.doesNotMatch(draft("What time is sign-in on Sunday?"), /register\./);
});
