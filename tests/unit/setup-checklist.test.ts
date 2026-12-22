import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSetupChecklist, formatMinutes, type SetupInput } from "../../lib/setup-checklist";

const NOW = new Date("2027-01-05T15:00:00Z");
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

function input(overrides: Partial<SetupInput> = {}): SetupInput {
  return {
    campName: "My Camp",
    campCreatedAt: minutesAgo(10),
    registrationPortalUrl: null,
    knowledgeCount: 0,
    draftCount: 0,
    approvedAt: [],
    now: NOW,
    ...overrides,
  };
}

const step = (c: ReturnType<typeof buildSetupChecklist>, id: string) => c.steps.find((s) => s.id === id)!;

test("a brand-new camp starts with nothing done", () => {
  const c = buildSetupChecklist(input());
  assert.equal(c.doneCount, 0);
  assert.equal(c.requiredCount, 4);
  assert.equal(c.percent, 0);
  assert.equal(c.complete, false);
  assert.deepEqual(
    c.steps.map((s) => s.id),
    ["name", "answers", "portal", "first_email", "approve"],
  );
});

test("steps tick off from data, not by hand", () => {
  const c = buildSetupChecklist(
    input({
      campName: "Camp Kawartha",
      knowledgeCount: 19,
      registrationPortalUrl: "https://register.example.com/kawartha",
      draftCount: 4,
      approvedAt: [minutesAgo(3), minutesAgo(2), minutesAgo(1)],
    }),
  );
  assert.ok(c.steps.every((s) => s.done));
  assert.equal(c.complete, true);
  assert.equal(c.percent, 100);
});

test("the default and a blank camp name don't count as named", () => {
  assert.equal(step(buildSetupChecklist(input({ campName: "My Camp" })), "name").done, false);
  assert.equal(step(buildSetupChecklist(input({ campName: "   " })), "name").done, false);
  assert.equal(step(buildSetupChecklist(input({ campName: null })), "name").done, false);
  assert.equal(step(buildSetupChecklist(input({ campName: "Camp Medeba" })), "name").done, true);
});

test("answers need 5 entries and show progress on the way", () => {
  const four = step(buildSetupChecklist(input({ knowledgeCount: 4 })), "answers");
  assert.equal(four.done, false);
  assert.equal(four.progress, "4 of 5");
  assert.equal(step(buildSetupChecklist(input({ knowledgeCount: 0 })), "answers").progress, undefined);
  assert.equal(step(buildSetupChecklist(input({ knowledgeCount: 5 })), "answers").done, true);
});

test("the portal link is optional: completion doesn't wait for it", () => {
  const c = buildSetupChecklist(
    input({ campName: "Camp IAWAH", knowledgeCount: 6, draftCount: 3, approvedAt: [minutesAgo(5), minutesAgo(4), minutesAgo(3)] }),
  );
  assert.equal(step(c, "portal").done, false);
  assert.equal(step(c, "portal").optional, true);
  assert.equal(c.complete, true);
  assert.equal(c.doneCount, 4);
});

test("approvals count up to 3", () => {
  const two = buildSetupChecklist(input({ draftCount: 2, approvedAt: [minutesAgo(5), minutesAgo(4)] }));
  assert.equal(step(two, "first_email").done, true);
  assert.equal(step(two, "approve").done, false);
  assert.equal(step(two, "approve").progress, "2 of 3");
});

test("timing: minutes from sign-up to the first approved draft, earliest wins", () => {
  const c = buildSetupChecklist(
    input({ campCreatedAt: minutesAgo(60), draftCount: 2, approvedAt: [minutesAgo(10), minutesAgo(38)] }),
  );
  assert.equal(c.timing?.firstApprovalMinutes, 22);
  assert.equal(c.timing?.withinTarget, true);
  assert.equal(c.timing?.elapsedMinutes, null);
});

test("timing: over the 30-minute aim is reported as such", () => {
  const c = buildSetupChecklist(input({ campCreatedAt: minutesAgo(90), approvedAt: [minutesAgo(45)] }));
  assert.equal(c.timing?.firstApprovalMinutes, 45);
  assert.equal(c.timing?.withinTarget, false);
});

test("timing: elapsed time while nothing is approved yet", () => {
  const c = buildSetupChecklist(input({ campCreatedAt: minutesAgo(12) }));
  assert.equal(c.timing?.elapsedMinutes, 12);
  assert.equal(c.timing?.firstApprovalMinutes, null);
});

test("timing is hidden for camps older than two weeks and for bad dates", () => {
  assert.equal(buildSetupChecklist(input({ campCreatedAt: minutesAgo(60 * 24 * 30) })).timing, null);
  assert.equal(buildSetupChecklist(input({ campCreatedAt: null })).timing, null);
  assert.equal(buildSetupChecklist(input({ campCreatedAt: "not a date" })).timing, null);
});

test("formatMinutes reads naturally", () => {
  assert.equal(formatMinutes(0), "under a minute");
  assert.equal(formatMinutes(1), "1 minute");
  assert.equal(formatMinutes(22), "22 minutes");
  assert.equal(formatMinutes(60), "1 hour");
  assert.equal(formatMinutes(65), "1 hour 5 minutes");
  assert.equal(formatMinutes(60 * 24 * 3 + 7), "3 days");
});
