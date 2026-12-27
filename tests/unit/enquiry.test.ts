import assert from "node:assert/strict";
import { test } from "node:test";
import { bookingsDuring, cleanEnquiry, readEnquiryOffline } from "../../lib/enquiry";
import { analyzeOffline } from "../../lib/ai/offline";
import { buildSeed } from "../../lib/demo/seed";
import type { KnowledgeSnippet } from "../../lib/ai/email";

const TODAY = "2026-12-26";
const read = (text: string, sender?: string) => readEnquiryOffline(text, TODAY, sender);

test("reads the group, dates and headcount from a rental email", () => {
  assert.deepEqual(
    read("We'd like to book the lodge from Friday, March 12 to Sunday, March 14 for about 45 people. Northgate Community Church youth group"),
    { group_name: "Northgate Community Church youth group", arrival_date: "2027-03-12", departure_date: "2027-03-14", headcount: 45 }
  );
});

const DATES: [string, string | null, string | null][] = [
  ["March 12-14", "2027-03-12", "2027-03-14"],
  ["March 12th to 14th", "2027-03-12", "2027-03-14"],
  ["Feb 26 to Feb 28", "2027-02-26", "2027-02-28"],
  ["April 30 to May 2", "2027-04-30", "2027-05-02"],
  ["December 30 to January 1", "2026-12-30", "2027-01-01"],
  ["the weekend of March 13", "2027-03-12", "2027-03-14"],
  ["a weekend in March", null, null],
  ["sometime this spring", null, null],
  ["February 30 to March 2", null, null],
];
for (const [phrase, arrival, departure] of DATES) {
  test(`dates: ${phrase}`, () => {
    const found = read(`Can our youth group rent the lodge ${phrase}?`);
    assert.equal(found?.arrival_date, arrival);
    assert.equal(found?.departure_date, departure);
  });
}

for (const email of [
  "What time is pickup on Friday?",
  "Can my daughter share a cabin with her friend?",
  "Is my son's youth group retreat still going ahead, and what should he bring?",
  "When is the balance due?",
]) {
  test(`not a group enquiry: ${email}`, () => assert.equal(read(email), null));
}

test("a name is used when the email gives no group name", () => {
  assert.equal(read("Could our group rent the lodge? There are 30 of us.", "Tanya Brooks")?.group_name, "Tanya Brooks's group");
});

test("made-up or impossible values are dropped, whoever wrote them", () => {
  assert.equal(cleanEnquiry(null), null);
  assert.deepEqual(cleanEnquiry({ group_name: "  ", arrival_date: "2027-02-30", departure_date: "2027-03-01", headcount: -4 }), {
    group_name: null, arrival_date: null, departure_date: null, headcount: null,
  });
  assert.equal(cleanEnquiry({ arrival_date: "2027-03-12", departure_date: "2027-03-10" })?.departure_date, null);
  assert.equal(cleanEnquiry({ headcount: "" })?.headcount, null);
});

test("bookings clash only when they share a night", () => {
  const booked = [{ id: "1", name: "Grace", arrival_date: "2027-03-12", departure_date: "2027-03-14" }];
  const clash = (a: string, d: string | null) => bookingsDuring(booked, a, d).length;
  assert.equal(clash("2027-03-13", "2027-03-15"), 1);
  assert.equal(clash("2027-03-10", "2027-03-20"), 1);
  assert.equal(clash("2027-03-14", "2027-03-16"), 0);
  assert.equal(clash("2027-03-10", "2027-03-12"), 0);
  assert.equal(clash("2027-03-13", null), 1);
  assert.equal(bookingsDuring(booked, null, null).length, 0);
});

test("the reply gives the rate, asks for what's missing and never says the dates are free", () => {
  const knowledgeBase = buildSeed().knowledge_base as unknown as KnowledgeSnippet[];
  const vague = analyzeOffline({ originalEmail: "Could our church youth group book the lodge for a weekend in March?", knowledgeBase });
  assert.match(vague.draft, /\$95 per person/);
  assert.match(vague.draft, /exact dates you'd like and how many people/);
  assert.equal(vague.suggested_task, null);
  const full = analyzeOffline({ originalEmail: "Could our youth group book the lodge March 12 to 14? We're 45 people.", knowledgeBase });
  assert.match(full.draft, /45 people, Mar 12 to Mar 14/);
  assert.match(full.draft, /confirm whether those dates are open/);
});
