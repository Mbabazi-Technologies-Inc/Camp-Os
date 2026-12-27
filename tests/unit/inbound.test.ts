import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  campAddresses,
  gmailConfirmLink,
  handleInbound,
  htmlToText,
  parseInbound,
  secretMatches,
  type InboundCamp,
  type InboundEmail,
  type InboundStore,
} from "../../lib/inbound";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/inbound/${name}.json`, import.meta.url), "utf8"));
const basic = (secret: string) => new Headers({ authorization: "Basic " + Buffer.from(`postmark:${secret}`).toString("base64") });

test("a plain email keeps the family's own name, address and words", () => {
  const email = parseInbound(fixture("plain"))!;
  assert.equal(email.fromName, "Jordan Parker");
  assert.equal(email.fromEmail, "jordan.parker@example.com");
  assert.equal(email.subject, "Early pickup Friday?");
  assert.match(email.body, /pick Maya up at 3/);
  assert.equal(email.messageId, "<abc@mail.example.com>");
  // An auto-forwarded email's "To" is the camp's own inbox; ours is OriginalRecipient.
  assert.deepEqual(campAddresses(email, "inbox.example"), ["sample-camp-0a1b2c3d4e"]);
});

test("an HTML-only email becomes readable text, without styles or scripts", () => {
  const email = parseInbound(fixture("html-only"))!;
  assert.equal(email.body, "Hello,\nWhat should we pack for overnight camp?\nIs a tent needed?\n- Boots");
  assert.equal(email.fromName, null);
});

test("hostile HTML is read quickly", () => {
  const started = Date.now();
  htmlToText("<style".repeat(60_000));
  htmlToText("<".repeat(300_000));
  htmlToText("<p ".repeat(100_000));
  assert.ok(Date.now() - started < 1500, `took ${Date.now() - started}ms`);
});

test("an email forwarded by hand is credited to the family, not the director", () => {
  const forwarded = (body: string, subject = "Fwd: Refund question") =>
    parseInbound({ ...fixture("plain"), FromFull: { Email: "director@samplecamp.example", Name: "Dana" }, Subject: subject, TextBody: body })!;
  const gmail = forwarded(
    "---------- Forwarded message ---------\nFrom: Priya Shah <priya@example.com>\nDate: Mon, 4 Jan 2027\nSubject: Refund question\nTo: <office@samplecamp.example>\n\n\nHi, can we get a refund?"
  );
  assert.deepEqual([gmail.fromName, gmail.fromEmail, gmail.subject, gmail.body], ["Priya Shah", "priya@example.com", "Refund question", "Hi, can we get a refund?"]);
  const outlook = forwarded("From: Sam Lee <sam@example.com>\nSent: Monday\nTo: Office\nSubject: Bus times\n\nWhen does the bus leave?", "FW: Bus times");
  assert.deepEqual([outlook.fromName, outlook.fromEmail, outlook.body], ["Sam Lee", "sam@example.com", "When does the bus leave?"]);
  // Nothing to unwrap: leave it alone rather than guess.
  assert.equal(forwarded("See below, thanks").fromEmail, "director@samplecamp.example");
});

test("only a real Google link is offered for confirming", () => {
  const from = (body: string, address = "forwarding-noreply@google.com", senderVerified = true) =>
    ({ fromEmail: address, body, senderVerified }) as InboundEmail;
  const good = "https://mail-settings.google.com/mail/vf-%5Babc%5D-xyz";
  assert.equal(gmailConfirmLink(from(`To allow, click:\n${good}\n`)), good);
  assert.equal(gmailConfirmLink(from("https://mail-settings.google.com.evil.example/mail/vf-1")), null);
  assert.equal(gmailConfirmLink(from("https://mail.google.com/other")), null);
  assert.equal(gmailConfirmLink(from(good, "someone@example.com")), null);
  assert.equal(gmailConfirmLink(from(good, undefined, false)), null);
});

const SIGNED = { Name: "X-Spam-Tests", Value: "DKIM_SIGNED,DKIM_VALID,DKIM_VALID_AU,SPF_PASS" };

test("someone pretending to be Google can't put their own link in front of the director", async () => {
  const { log, send } = fakeStore();
  const claim = (Headers: unknown[]) => ({
    ...fixture("plain"),
    FromFull: { Email: "forwarding-noreply@google.com" },
    TextBody: "https://mail-settings.google.com/mail/vf-1",
    Headers,
  });
  // Signed by some other domain, not checked at all, or with a made-up result added.
  const otherDomain = { Name: "X-Spam-Tests", Value: "DKIM_SIGNED,DKIM_VALID,SPF_PASS" };
  for (const headers of [[otherDomain], [], [SIGNED, otherDomain], [otherDomain, SIGNED]]) {
    assert.equal((await send(claim(headers))).status, 200);
  }
  assert.ok(!log.some((l) => l.startsWith("link") || l.startsWith("save")));
  await send(claim([SIGNED]));
  assert.ok(log.includes("link camp-a"));
});

test("the password is checked, and a blank one never works", () => {
  assert.ok(secretMatches(basic("right"), "right"));
  assert.ok(secretMatches(new Headers({ "x-inbound-secret": "right" }), "right"));
  assert.ok(!secretMatches(basic("wrong"), "right"));
  assert.ok(!secretMatches(new Headers(), "right"));
  assert.ok(!secretMatches(new Headers(), ""));
});

function fakeStore(camp: InboundCamp | null = { id: "camp-a", writeReplies: true }) {
  const log: string[] = [];
  const known = new Set<string>();
  const store: InboundStore = {
    async findCamp(address) {
      log.push(`find ${address}`);
      return address === "sample-camp-0a1b2c3d4e" ? camp : null;
    },
    async saveConfirmLink(id) { log.push(`link ${id}`); },
    async saveEmail(c, email) {
      if (known.has(email.messageId!)) return null;
      known.add(email.messageId!);
      log.push(`save ${c.id}`);
      return "draft-1";
    },
    async writeReply(c, id) { log.push(`write ${c.id} ${id}`); },
  };
  const send = (payload: unknown, headers = basic("s3cret")) =>
    handleInbound({ headers, secret: "s3cret", domain: "inbox.example", read: async () => payload, store });
  return { log, send };
}

test("a wrong password gets 401 and nothing is read", async () => {
  const { log } = fakeStore();
  let read = false;
  const result = await handleInbound({
    headers: basic("nope"), secret: "s3cret", domain: "inbox.example",
    read: async () => { read = true; return {}; },
    store: {} as InboundStore,
  });
  assert.equal(result.status, 401);
  assert.equal(read, false);
  assert.deepEqual(log, []);
});

test("an unknown address gets 404 and nothing is stored", async () => {
  const { log, send } = fakeStore();
  const result = await send({ ...fixture("plain"), OriginalRecipient: "someone-else@inbox.example" });
  assert.equal(result.status, 404);
  assert.deepEqual(log, ["find someone-else"]);
});

test("a known address saves the email in that camp first, then writes the reply", async () => {
  const { log, send } = fakeStore();
  assert.equal((await send(fixture("plain"))).status, 200);
  assert.deepEqual(log, ["find sample-camp-0a1b2c3d4e", "save camp-a", "write camp-a draft-1"]);
  // The provider tries again: no second copy, no second AI reply.
  assert.equal((await send(fixture("plain"))).message, "Already received");
  assert.equal(log.filter((l) => l.startsWith("write")).length, 1);
});

test("after the trial the email is still kept, but no reply is written", async () => {
  const { log, send } = fakeStore({ id: "camp-a", writeReplies: false });
  assert.equal((await send(fixture("plain"))).status, 200);
  assert.deepEqual(log.slice(1), ["save camp-a"]);
});

test("Google's confirmation, out-of-office notes and unreadable posts never become emails", async () => {
  const { log, send } = fakeStore();
  await send({ ...fixture("plain"), FromFull: { Email: "forwarding-noreply@google.com" }, TextBody: "https://mail-settings.google.com/mail/vf-1", Headers: [SIGNED] });
  await send({ ...fixture("plain"), Headers: [{ Name: "Auto-Submitted", Value: "auto-replied" }] });
  assert.ok(log.includes("link camp-a"));
  assert.ok(!log.some((l) => l.startsWith("save")));
  assert.equal((await send("nonsense")).status, 400);
});
