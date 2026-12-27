import assert from "node:assert/strict";
import { test } from "node:test";
import { sensitiveAnalysis } from "../../lib/ai/email";
import { DEFAULT_MODEL, RETIRED_MODELS, aiLimits, aiModel, reasoningFor } from "../../lib/ai/model";
import { blanksIn } from "../../lib/blanks";
import { parseContact } from "../../lib/contacts";
import { closeCamp, type CloseCampSteps } from "../../lib/delete-camp";
import { safePath } from "../../lib/safe-path";

test("the default model isn't one OpenAI is switching off", () => {
  assert.ok(!RETIRED_MODELS.includes(DEFAULT_MODEL));
  assert.equal(aiModel({}), DEFAULT_MODEL);
  assert.equal(aiModel({ OPENAI_MODEL: " other " }), "other");
  assert.deepEqual(reasoningFor(DEFAULT_MODEL), { reasoning_effort: "low" });
  assert.deepEqual(reasoningFor("gpt-4.1"), {});
});

test("AI limits have safe defaults and ignore nonsense", () => {
  assert.deepEqual(aiLimits({}), { daily: 200, monthly: 2000 });
  assert.deepEqual(aiLimits({ AI_DAILY_LIMIT: "5", AI_MONTHLY_LIMIT: "0" }), { daily: 5, monthly: 0 });
  assert.deepEqual(aiLimits({ AI_DAILY_LIMIT: "lots", AI_MONTHLY_LIMIT: "-1" }), { daily: 200, monthly: 2000 });
});

test("contacts are an email address or a web link", () => {
  assert.deepEqual(parseContact(" nurse@camp.ca "), { ok: true, value: "nurse@camp.ca" });
  assert.deepEqual(parseContact("camp.ca/health"), { ok: true, value: "https://camp.ca/health" });
  assert.deepEqual(parseContact(""), { ok: true, value: null });
  for (const bad of ["javascript:alert(1)", "ask Dana", "ftp://camp.ca", "a@b", "https://user@evil.example"]) {
    assert.deepEqual(parseContact(bad), { ok: false }, bad);
  }
});

test("the holding reply points to the right person and repeats nothing", () => {
  const contacts = { health_contact: "nurse@camp.ca", dietary_contact: "kitchen@camp.ca", billing_contact: "office@camp.ca" };
  const diet = sensitiveAnalysis("Ann", ["medical"], "Lucy is celiac and has asthma", contacts).draft;
  assert.match(diet, /Meals and allergies: kitchen@camp\.ca/);
  assert.match(diet, /Health and medication: nurse@camp\.ca/);
  assert.doesNotMatch(diet, /Lucy|celiac|asthma|office@/i);
  const pay = sensitiveAnalysis("Ann", ["payment"], "my card is 4111", contacts).draft;
  assert.match(pay, /Payments: office@camp\.ca/);
  assert.doesNotMatch(pay, /nurse|kitchen|4111/);
  assert.doesNotMatch(sensitiveAnalysis("Ann", ["incident"], "food fight", contacts).draft, /@/);
  assert.doesNotMatch(sensitiveAnalysis("Ann", ["medical"], "asthma").draft, /directly/);
});

test("blanks left in a reply are found", () => {
  assert.deepEqual(blanksIn("A deposit of [$50], paid [2 weeks] before. [$50]"), ["[$50]", "[2 weeks]"]);
  assert.deepEqual(blanksIn("All set (really)."), []);
});

test("signing in only ever leads back into the app", () => {
  assert.equal(safePath("/tasks?x=1#y"), "/tasks?x=1#y");
  for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "javascript:alert(1)", "", null]) {
    assert.equal(safePath(bad), "/dashboard", String(bad));
  }
});

function steps(over: Partial<CloseCampSteps> = {}) {
  const log: string[] = [];
  const all: CloseCampSteps = {
    camp: async () => ({ name: "Sample Camp", subscriptionId: "sub_1" }),
    memberIds: async () => ["u1", "u2"],
    cancelSubscription: async () => void log.push("cancel"),
    revokeGoogle: async () => void log.push("google"),
    deleteCamp: async () => void log.push("camp"),
    deleteLogin: async (id) => void log.push(id),
    ...over,
  };
  return { log, all };
}

test("deleting a camp stops the billing first, then removes everything", async () => {
  const { log, all } = steps();
  assert.deepEqual(await closeCamp("director", " sample camp ", all), { ok: true, loginsLeft: 0 });
  assert.deepEqual(log, ["cancel", "google", "camp", "u1", "u2"]);
});

test("staff, a wrong name or a billing failure delete nothing", async () => {
  for (const [role, name] of [["staff", "Sample Camp"], ["director", "Other Camp"], ["director", ""]]) {
    const { log, all } = steps();
    assert.equal((await closeCamp(role, name, all)).ok, false);
    assert.deepEqual(log, []);
  }
  const { log, all } = steps({ cancelSubscription: async () => { throw new Error("down"); } });
  assert.equal((await closeCamp("director", "Sample Camp", all)).ok, false);
  assert.deepEqual(log, []);
});
