"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { requireCamp } from "@/lib/auth";
import { SETUP_DISMISS_COOKIE } from "@/lib/setup-checklist";

/**
 * Hides the setup checklist on this device. A cookie, not a column, so it
 * needs no schema change; it holds the camp id so another camp signing in on
 * the same browser still sees its own checklist.
 */
export async function dismissSetupChecklist() {
  const { campId } = await requireCamp();
  const jar = await cookies();
  jar.set(SETUP_DISMISS_COOKIE, campId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/dashboard");
}
