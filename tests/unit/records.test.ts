import assert from "node:assert/strict";
import { test } from "node:test";
import { approvalsCsv, dayStart, median, parsePeriod, summarize, type RecordRow } from "../../lib/records";

const row = (over: Partial<RecordRow> = {}): RecordRow => ({
  id: "d1", category: "pickup", source: "manual", status: "pending", created_at: "2027-01-05T15:00:00Z",
  sensitive_kinds: null, draft_problem: null, approved_at: null, approved_by_name: null, edited_before_approval: null, ...over,
});
const approved = (minutes: number, over: Partial<RecordRow> = {}) =>
  row({ status: "approved", approved_at: new Date(Date.parse("2027-01-05T15:00:00Z") + minutes * 60_000).toISOString(), approved_by_name: "Dana", edited_before_approval: false, ...over });

test("the summary counts each email once, in the right place", () => {
  const s = summarize([
    approved(10), approved(30, { edited_before_approval: true, category: "billing" }), approved(100, { sensitive_kinds: ["medical"], category: "medical" }),
    approved(20, { draft_problem: "limit", edited_before_approval: true }), row(), row({ status: "dismissed", category: null }),
  ]);
  assert.deepEqual(s, {
    sorted: 6, written: 4, approvedUnchanged: 1, approvedEdited: 1, heldForYou: 1, medianMinutes: 25,
    topCategories: [{ label: "Pickup / Drop-off", count: 3 }, { label: "Billing", count: 1 }, { label: "Medical", count: 1 }, { label: "Other", count: 1 }],
  });
  assert.equal(summarize([]).medianMinutes, null);
  assert.equal(median([3, 1, 2]), 2);
});

test("the spreadsheet has no family details and can't run formulas", () => {
  const csv = approvalsCsv([{ ...approved(5, { approved_by_name: '=HYPERLINK("x")' }), sender_name: "Ann Wu", original_email: "secret" } as RecordRow, row()]);
  assert.equal(csv.trim().split("\r\n").length, 2);
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
  assert.doesNotMatch(csv, /Ann Wu|secret/);
});

test("periods default to 30 days, include both ends and forgive a swap", () => {
  assert.deepEqual(parsePeriod({}, "2027-01-30"), { from: "2027-01-01", to: "2027-01-30" });
  assert.deepEqual(parsePeriod({ from: "2027-02-01", to: "2027-01-01" }, "2027-03-01"), { from: "2027-01-01", to: "2027-02-01" });
  assert.deepEqual(parsePeriod({ from: "nope", to: "2027-13-40" }, "2027-01-30"), { from: "2027-01-01", to: "2027-01-30" });
  assert.equal(dayStart("2027-01-05", "America/Toronto"), "2027-01-05T05:00:00.000Z");
  assert.equal(dayStart("2027-03-14", "America/Toronto", 1), "2027-03-15T04:00:00.000Z"); // clocks change
});
