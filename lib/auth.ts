import { redirect } from "next/navigation";
import { withSaved } from "@/lib/saved";
import { createClient } from "@/lib/supabase/server";
import type { MemberRole } from "@/lib/supabase/database.types";
import { isStripeConfigured, isSupabaseConfigured } from "@/lib/env";
import { billingState, type BillingState } from "@/lib/billing";

export interface CampContext {
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  userEmail: string | null;
  fullName: string | null;
  campId: string;
  role: MemberRole;
  /** Directors, and the staff they have let into the parent inbox. */
  readsInbox: boolean;
}

// Loads the signed-in user and the camp they belong to. Redirects to /login
// when signed out, and to /no-access when their access has ended or a director
// removed them: the database then shows them no camp.
export async function requireCamp(): Promise<CampContext> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const [{ data: profile, error }, { data: camps, error: campError }] = await Promise.all([
    supabase.from("profiles").select("camp_id, role, full_name, inbox_access").eq("id", user.id).maybeSingle(),
    supabase.from("camps").select("id"),
  ]);
  // A failed lookup isn't the same as having no access.
  if (error || campError) throw new Error("Couldn't load this account's camp.");
  if (!profile?.camp_id || (isSupabaseConfigured() && !camps?.length)) redirect("/no-access");

  return {
    supabase,
    userId: user.id,
    userEmail: user.email ?? null,
    fullName: profile.full_name,
    campId: profile.camp_id,
    role: profile.role,
    readsInbox: profile.role === "director" || profile.inbox_access === true,
  };
}

/**
 * The camp's billing state, or null when billing isn't configured (demo mode,
 * CI, no Stripe keys): then nothing is gated.
 */
export async function getCampBilling(
  supabase: CampContext["supabase"],
  campId: string
): Promise<BillingState | null> {
  if (!isStripeConfigured()) return null;
  const { data: camp } = await supabase
    .from("camps")
    .select("subscription_status, trial_ends_at, stripe_customer_id, stripe_subscription_id")
    .eq("id", campId)
    .maybeSingle();
  return camp ? billingState(camp) : null;
}

/**
 * Like requireCamp, for anything that changes data. Once the trial has ended
 * without an active subscription the camp is read-only: data stays, but
 * changes are refused and the user is sent to the billing page.
 */
export async function requireWritableCamp(): Promise<CampContext> {
  const ctx = await requireCamp();
  const billing = await getCampBilling(ctx.supabase, ctx.campId);
  if (billing?.readOnly) redirect("/settings/billing?locked=1");
  return ctx;
}

function needsInbox<T extends CampContext>(ctx: T): T {
  if (!ctx.readsInbox) redirect(withSaved("/dashboard", "Ask a director if you need to open the inbox."));
  return ctx;
}

/** For pages that show parents' emails. The database enforces the same rule. */
export async function requireInbox(): Promise<CampContext> {
  return needsInbox(await requireCamp());
}

/** For actions that change parents' emails. */
export async function requireWritableInbox(): Promise<CampContext> {
  return needsInbox(await requireWritableCamp());
}
