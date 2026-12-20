import { test } from "node:test";
import assert from "node:assert/strict";
import { isPortalTopic, parsePortalUrl, portalPromptLine } from "../../lib/registration-portal";
import { analyzeOffline } from "../../lib/ai/offline";
import { analyzeAndDraftEmail } from "../../lib/ai/email";

const PORTAL = "https://maplecamp.campbrainregistration.com/";

test("portal link: http(s) only, empty clears, bare host gets https", () => {
  assert.deepEqual(parsePortalUrl(""), { ok: true, url: null });
  assert.deepEqual(parsePortalUrl("   "), { ok: true, url: null });
  assert.deepEqual(parsePortalUrl("https://maplecamp.campbrainregistration.com"), { ok: true, url: PORTAL });
  assert.deepEqual(parsePortalUrl("maplecamp.campbrainregistration.com"), { ok: true, url: PORTAL });
  assert.deepEqual(parsePortalUrl("http://camp.example.org/register"), {
    ok: true,
    url: "http://camp.example.org/register",
  });
  for (const bad of [
    "javascript:alert(1)",
    "ftp://camp.example.org",
    "mailto:office@camp.org",
    "data:text/html,hi",
    "https://localhost",
    "https://user:pass@camp.example.org",
    "not a url at all",
    "https://" + "a".repeat(600) + ".com",
  ]) {
    assert.equal(parsePortalUrl(bad).ok, false, bad);
  }
});

test("portal topics: forms, payments and accounts, not pickups", () => {
  assert.ok(isPortalTopic("Where do I fill in the medical form?"));
  assert.ok(isPortalTopic("When is the balance due?"));
  assert.ok(isPortalTopic("I forgot my password for the camp account"));
  assert.equal(isPortalTopic("Can I pick up Sam at 1pm on Friday?"), false);
});

test("offline drafts link the portal for form, payment and account questions only", () => {
  const kb = [{ category: "pickup", title: "Pickup times", content: "Pickup is from 4pm to 5pm at the main lodge." }];
  const billing = analyzeOffline({
    originalEmail: "Hi, when is the balance due and can I pay in instalments?",
    senderName: "Jordan Parker",
    knowledgeBase: kb,
    registrationPortalUrl: PORTAL,
  });
  assert.match(billing.draft, /registration portal: https:\/\/maplecamp\.campbrainregistration\.com\//);

  const form = analyzeOffline({
    originalEmail: "Where do I upload the health form?",
    knowledgeBase: kb,
    registrationPortalUrl: PORTAL,
  });
  assert.ok(form.draft.includes(PORTAL));

  const pickup = analyzeOffline({
    originalEmail: "Can I collect Sam early on Friday? What time does pickup start?",
    knowledgeBase: kb,
    registrationPortalUrl: PORTAL,
  });
  assert.equal(pickup.draft.includes(PORTAL), false);

  const unset = analyzeOffline({ originalEmail: "When is the balance due?", knowledgeBase: kb });
  assert.equal(unset.draft.includes("registration portal"), false);
});

test("the AI prompt line carries the link only when it is set", async () => {
  assert.ok(portalPromptLine(PORTAL).includes(PORTAL));
  // With no OpenAI key, analyzeAndDraftEmail uses the offline writer and passes the link through.
  const saved = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    const analysis = await analyzeAndDraftEmail({
      originalEmail: "How do I log in to update my contact details on our account?",
      knowledgeBase: [],
      registrationPortalUrl: PORTAL,
    });
    assert.ok(analysis.draft.includes(PORTAL));
  } finally {
    if (saved !== undefined) process.env.OPENAI_API_KEY = saved;
  }
});

test("portal link: the stored (normalised) form must fit the 500-character limit", () => {
  // 100 "é" become 600 characters once percent-encoded.
  const accented = `https://camp.example.com/${"é".repeat(100)}`;
  assert.ok(accented.length <= 500);
  assert.deepEqual(parsePortalUrl(accented), { ok: false, error: "That link is too long." });
  // A bare host right at the limit grows past it when "https://" is added.
  const bare = `camp.example.com/${"a".repeat(500 - "camp.example.com/".length)}`;
  assert.equal(bare.length, 500);
  assert.deepEqual(parsePortalUrl(bare), { ok: false, error: "That link is too long." });
  // Still accepted when the normalised link fits.
  const fits = `https://camp.example.com/${"a".repeat(400)}`;
  assert.deepEqual(parsePortalUrl(fits), { ok: true, url: fits });
});
