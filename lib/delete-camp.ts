// Closing a camp's account: stop the billing, then remove everything. The steps
// are passed in so the order can be tested without Stripe or a database.

export interface CloseCampSteps {
  /** The camp's name and live Stripe subscription, straight from the database. */
  camp(): Promise<{ name: string; subscriptionId: string | null } | null>;
  memberIds(): Promise<string[]>;
  cancelSubscription(id: string): Promise<void>;
  revokeGoogle(): Promise<void>;
  deleteCamp(): Promise<void>;
  deleteLogin(userId: string): Promise<void>;
}

export type CloseCampResult = { ok: true; loginsLeft: number } | { ok: false; error: string };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export async function closeCamp(role: string, typedName: string, steps: CloseCampSteps): Promise<CloseCampResult> {
  if (role !== "director") return { ok: false, error: "Only a director can delete the camp." };
  const camp = await steps.camp();
  if (!camp) return { ok: false, error: "We couldn't find your camp. Nothing was deleted." };
  if (!same(typedName, camp.name)) {
    return { ok: false, error: "That name doesn't match, so nothing was deleted." };
  }

  // Billing first: if it can't be stopped, keep the camp so nobody pays for
  // something they can no longer open.
  if (camp.subscriptionId) {
    try {
      await steps.cancelSubscription(camp.subscriptionId);
    } catch {
      return { ok: false, error: "We couldn't cancel your plan, so nothing was deleted. Please try again." };
    }
  }
  const members = await steps.memberIds();
  await steps.revokeGoogle().catch(() => undefined);
  try {
    await steps.deleteCamp();
  } catch {
    return { ok: false, error: "We couldn't delete the camp. Your plan is cancelled. Please try again, or write to us." };
  }
  // The records are gone. A login that can't be removed opens nothing.
  const results = await Promise.allSettled(members.map((id) => steps.deleteLogin(id)));
  return { ok: true, loginsLeft: results.filter((r) => r.status === "rejected").length };
}
