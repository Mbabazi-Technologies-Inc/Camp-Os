import { test } from "node:test";
import assert from "node:assert/strict";
import { billingState, mapStripeStatus } from "../../lib/billing";

const NOW = new Date("2026-11-12T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

function camp(
  status: "trialing" | "active" | "past_due" | "canceled",
  trialEndsInDays: number,
  subscriptionId: string | null = null
) {
  return {
    subscription_status: status,
    trial_ends_at: new Date(NOW.getTime() + trialEndsInDays * DAY).toISOString(),
    stripe_customer_id: subscriptionId ? "cus_1" : null,
    stripe_subscription_id: subscriptionId,
  };
}

test("a camp in its trial can write and sees the days left", () => {
  const state = billingState(camp("trialing", 29.5), NOW);
  assert.equal(state.readOnly, false);
  assert.equal(state.trialDaysLeft, 30);
});

test("an ended trial without an active subscription is read-only", () => {
  for (const status of ["trialing", "past_due", "canceled"] as const) {
    const state = billingState(camp(status, -1), NOW);
    assert.equal(state.readOnly, true, status);
    assert.equal(state.trialDaysLeft, 0);
  }
});

test("an active subscription is never read-only", () => {
  assert.equal(billingState(camp("active", -100), NOW).readOnly, false);
});

test("a subscription converting from its trial isn't locked while the webhook catches up", () => {
  assert.equal(billingState(camp("trialing", -0.01, "sub_1"), NOW).readOnly, false);
  assert.equal(billingState(camp("past_due", -1, "sub_1"), NOW).readOnly, true);
  assert.equal(billingState(camp("canceled", -1, "sub_1"), NOW).readOnly, true);
});

test("Stripe statuses collapse into the four CampFlow statuses", () => {
  assert.equal(mapStripeStatus("active"), "active");
  assert.equal(mapStripeStatus("trialing"), "trialing");
  assert.equal(mapStripeStatus("past_due"), "past_due");
  assert.equal(mapStripeStatus("unpaid"), "past_due");
  assert.equal(mapStripeStatus("incomplete"), "past_due");
  assert.equal(mapStripeStatus("paused"), "past_due");
  assert.equal(mapStripeStatus("canceled"), "canceled");
  assert.equal(mapStripeStatus("incomplete_expired"), "canceled");
});

// Plan choice at checkout: monthly always, yearly once its Stripe price is set.
import {
  PLAN_PRICES,
  annualSavingPercent,
  availableIntervals,
  parseInterval,
  planSummary,
  priceIdFor,
} from "../../lib/billing";

test("monthly is the only plan until an annual price is configured", () => {
  const env = { STRIPE_PRICE_ID: "price_month" };
  assert.deepEqual(availableIntervals(env), ["month"]);
  assert.equal(priceIdFor("month", env), "price_month");
  assert.equal(priceIdFor("year", env), null);
});

test("an annual price adds the yearly plan", () => {
  const env = { STRIPE_PRICE_ID: "price_month", STRIPE_PRICE_ID_ANNUAL: " price_year " };
  assert.deepEqual(availableIntervals(env), ["month", "year"]);
  assert.equal(priceIdFor("year", env), "price_year");
});

test("a blank annual price is treated as not configured", () => {
  assert.deepEqual(availableIntervals({ STRIPE_PRICE_ID: "price_month", STRIPE_PRICE_ID_ANNUAL: "  " }), ["month"]);
});

test("form values other than 'year' mean monthly", () => {
  assert.equal(parseInterval("year"), "year");
  assert.equal(parseInterval("month"), "month");
  assert.equal(parseInterval(null), "month");
  assert.equal(parseInterval("lifetime"), "month");
});

test("annual saving is computed against twelve monthly payments", () => {
  assert.equal(annualSavingPercent({ month: { amount: 99, label: "" }, year: { amount: 990, label: "" } }), 17);
  assert.equal(annualSavingPercent({ month: { amount: 79, label: "" }, year: { amount: 948, label: "" } }), 0);
  assert.ok(PLAN_PRICES.year.amount < PLAN_PRICES.month.amount * 12, "yearly must cost less than 12 months");
});

test("the price line mentions yearly only when the yearly plan is configured", () => {
  assert.equal(planSummary(["month"]), PLAN_PRICES.month.label);
  assert.ok(!planSummary(["month"]).includes(PLAN_PRICES.year.label));
  assert.ok(planSummary(["month", "year"]).includes(PLAN_PRICES.year.label));
});
