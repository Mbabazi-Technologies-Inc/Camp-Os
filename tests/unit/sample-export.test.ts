import assert from "node:assert/strict";
import { test } from "node:test";
import { anonymise, buildSample, type SampleSource } from "../../lib/sample-export";
import { sampleFile } from "../../lib/sample-file";

const email = (over: Partial<SampleSource>): SampleSource => ({
  id: "e", original_email: "Hello", subject: null, sender_name: null, sender_email: null, sensitive_kinds: null, body_removed_at: null, ...over,
});

// Made-up families. Each lists what must not survive.
const SEEDED: [Partial<SampleSource>, string[]][] = [
  [{ original_email: "Hi there,\n\nMaya has a dentist appointment on Friday. Can I get her at 3pm?\n\nThanks,\nJordan Parker\n705-555-0142", sender_name: "Jordan Parker", subject: "Maya leaving early" }, ["Maya", "Jordan", "Parker", "555"]],
  [{ original_email: "Hello, we moved to 48 Birch Hollow Road, Barrie, ON L4M 5K2. Please update Eli's file.\nSam", sender_name: "Sam Whitfield" }, ["48", "Birch", "Hollow", "Barrie", "L4M", "5K2", "Eli", "Sam"]],
  [{ original_email: "can my son theo share a cabin with his friend? his name is theo okafor. email me at c.okafor82@example.com", sender_name: "Chidi Okafor" }, ["theo", "okafor", "example.com"]],
  [{ original_email: "Good morning,\nIs there a bus from Unit 4, 12 King St. West? Call (416) 555 0199 ext. 12 or 555-0123.\nRegards,\nMme. Geneviève Côté-Tremblay" }, ["Unit 4", "King", "416", "0199", "0123", "Geneviève", "Côté", "Tremblay"]],
  [{ original_email: "My daughter Priya and her cousin Anaya van der Berg want to be together. Priya’s birthday is June 4, 2016.", subject: "Fwd: Cabin request PRIYA" }, ["Priya", "PRIYA", "Anaya", "Berg", "2016"]],
  [{ original_email: "Will the July session have archery? Will loved it last year. Hope to hear soon,\nHope Will", sender_name: "Hope Will" }, ["Hope Will"]],
  [{ original_email: "Our member number is 88213467. See www.osei-family.example.org or facebook.com/renee.osei and @reneeosei", sender_name: "Renee Osei" }, ["88213467", "osei", "facebook"]],
  [{ original_email: "PLEASE CALL LIAM O'BRIEN AT +1 613.555.0177 ABOUT PICKUP" }, ["LIAM", "BRIEN", "613", "0177"]],
  [{ original_email: "Mr. Nguyen asked if Lakeview Public School can come in October. PO Box 221, Orillia.", sender_email: "minh.nguyen@example.ca" }, ["Nguyen", "Lakeview", "221", "Orillia"]],
  [{ original_email: "- Zoë needs a ride\n- Xavier does not\nBoth live at 9-201 Queen Street East" }, ["Zoë", "Xavier", "201", "Queen"]],
];

test("ten emails come out with no names, addresses, emails or phone numbers", () => {
  assert.equal(SEEDED.length, 10);
  const sample = buildSample(SEEDED.map(([e], i) => email({ id: String(i), ...e })), []);
  assert.equal(sample.length, 10);
  const file = sampleFile(sample);
  sample.forEach((s, i) => {
    const text = `${s.subject}\n${s.body}`;
    for (const secret of SEEDED[i][1]) {
      assert.ok(!text.toLowerCase().includes(secret.toLowerCase()), `email ${i + 1} still says "${secret}":\n${text}`);
    }
    assert.ok(file.includes(s.body));
  });
});

test("the question itself is still readable", () => {
  assert.equal(
    anonymise("Hi,\n\nCould Maya be picked up at 3pm on Friday, July 9? I'm at 705-555-0142.\n\nThanks,\nJordan Parker", new Set()),
    "Hi,\n\nCould [NAME] be picked up at 3pm on Friday, July 9? I'm at [PHONE].\n\nThanks,\n[NAME]"
  );
  assert.equal(anonymise("What does a weekend for 45 people in May 2027 cost?", new Set()), "What does a weekend for 45 people in May 2027 cost?");
});

test("people in the camp's records are found even without a capital", () => {
  const [one] = buildSample([email({ original_email: "is kofi in cabin 3 with ama this week?" })], ["Kofi Osei", "Ama Osei"]);
  assert.equal(one.body, "is [NAME] in cabin 3 with [NAME] this week?");
});

test("private emails are left out, even ones that were never marked", () => {
  const sample = buildSample(
    [
      email({ id: "marked", sensitive_kinds: ["medical"] }),
      email({ id: "unmarked", original_email: "My daughter Lucy has a peanut allergy and carries an EpiPen." }),
      email({ id: "card", original_email: "My card number is 4111 1111 1111 1111." }),
      email({ id: "removed", original_email: "", body_removed_at: "2027-01-01T00:00:00Z" }),
      email({ id: "fine", original_email: "What time does the bus leave?" }),
    ],
    []
  );
  assert.deepEqual(sample.map((s) => s.id), ["fine"]);
});

test("a very long email is cleaned quickly", () => {
  const started = Date.now();
  anonymise("1 a ".repeat(12_000), new Set());
  anonymise("Aa ".repeat(16_000), new Set());
  anonymise("a.".repeat(25_000), new Set());
  assert.ok(Date.now() - started < 3000, `took ${Date.now() - started}ms`);
});
