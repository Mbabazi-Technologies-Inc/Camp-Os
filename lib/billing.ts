// Billing rules shared by the billing page, the app layout and server actions.
// Pure functions only (no Stripe or Supabase calls) so they can be unit tested.

import type { SubscriptionStatus } from "./supabase/database.types";

export const TRIAL_DAYS = 30;

export type BillingInterval = "month" | "year";

/**
 * The prices shown in the app, in Canadian dollars. They must match the Stripe
 * prices in STRIPE_PRICE_ID (monthly) and STRIPE_PRICE_ID_ANNUAL (yearly).
 * Pricing is the founder's decision: change it here and in Stripe together.
 */
export const PLAN_PRICES: Record<BillingInterval, { amount: number; label: string }> = {
  month: { amount: 79, label: "CA$79/month" },
  year: { amount: 790, label: "CA$790/year" },
};

type PriceEnv = { STRIPE_PRICE_ID?: string; STRIPE_PRICE_ID_ANNUAL?: string; [key: string]: string | undefined };

/** The Stripe price id for an interval, or null when that plan isn't set up. */
export function priceIdFor(interval: BillingInterval, env: PriceEnv = process.env): string | null {
  const id = interval === "year" ? env.STRIPE_PRICE_ID_ANNUAL : env.STRIPE_PRICE_ID;
  return id && id.trim() ? id.trim() : null;
}

/** Plans a camp can choose at checkout: monthly always, annual once its price is set. */
export function availableIntervals(env: PriceEnv = process.env): BillingInterval[] {
  return (["month", "year"] as const).filter((i) => priceIdFor(i, env) !== null);
}

/** Reads the plan from a form value; anything unexpected means monthly. */
export function parseInterval(value: unknown): BillingInterval {
  return value === "year" ? "year" : "month";
}

/**
 * The price line shown to directors. Mentions the yearly price only when the
 * yearly plan can actually be bought (its Stripe price is configured).
 */
export function planSummary(intervals: BillingInterval[], prices = PLAN_PRICES): string {
  return intervals.includes("year")
    ? `${prices.month.label}, or ${prices.year.label} paid yearly,`
    : prices.month.label;
}

/** Whole-percent saving of the annual plan against twelve monthly payments. */
export function annualSavingPercent(prices = PLAN_PRICES): number {
  const twelveMonths = prices.month.amount * 12;
  if (twelveMonths <= 0) return 0;
  return Math.round(((twelveMonths - prices.year.amount) / twelveMonths) * 100);
}

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CampBillingFields {
  subscription_status: SubscriptionStatus;
  trial_ends_at: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
}

export interface BillingState {
  status: SubscriptionStatus;
  trialEndsAt: Date;
  /** Whole days left in the trial, 0 once it has ended. */
  trialDaysLeft: number;
  trialEnded: boolean;
  /** True when the camp may only read: the trial is over and it isn't paying. */
  readOnly: boolean;
  hasCustomer: boolean;
  /** A live (not canceled) Stripe subscription exists; change it in the portal. */
  hasSubscription: boolean;
}

export function billingState(camp: CampBillingFields, now: Date = new Date()): BillingState {
  const trialEndsAt = new Date(camp.trial_ends_at);
  const msLeft = trialEndsAt.getTime() - now.getTime();
  const trialEnded = msLeft <= 0;
  const hasSubscription =
    Boolean(camp.stripe_subscription_id) && camp.subscription_status !== "canceled";
  // A subscription still marked trialing is about to convert: Stripe's trial
  // ends at the same moment as ours, and the "active" webhook can lag a little.
  const paying =
    camp.subscription_status === "active" ||
    (hasSubscription && camp.subscription_status === "trialing");
  return {
    status: camp.subscription_status,
    trialEndsAt,
    trialDaysLeft: trialEnded ? 0 : Math.ceil(msLeft / DAY_MS),
    trialEnded,
    readOnly: trialEnded && !paying,
    hasCustomer: Boolean(camp.stripe_customer_id),
    hasSubscription,
  };
}

/**
 * Collapses Stripe's subscription statuses into the four statuses the app stores.
 * Anything that means "money isn't coming in" but might recover becomes
 * past_due; anything final becomes canceled.
 */
export function mapStripeStatus(status: string): SubscriptionStatus {
  switch (status) {
    case "active":
      return "active";
    case "trialing":
      return "trialing";
    case "canceled":
    case "incomplete_expired":
      return "canceled";
    case "past_due":
    case "unpaid":
    case "incomplete":
    case "paused":
    default:
      return "past_due";
  }
}
