"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCamp, requireWritableCamp } from "@/lib/auth";
import { parseContact } from "@/lib/contacts";
import { closeCamp } from "@/lib/delete-camp";
import { isStripeConfigured, isSupabaseConfigured } from "@/lib/env";
import { revokeGoogleAccess } from "@/lib/google-tokens";
import { getStripe } from "@/lib/stripe/client";
import { createAdminClient, createServerStore } from "@/lib/supabase/admin";
import { field } from "@/lib/form";
import { brand } from "@/lib/brand";
import { parsePortalUrl } from "@/lib/registration-portal";

function fail(message: string): never {
  redirect("/settings?error=" + encodeURIComponent(message));
}

function saved(message: string): never {
  revalidatePath("/settings");
  redirect("/settings?notice=" + encodeURIComponent(message));
}

export async function updateCampName(formData: FormData) {
  const { supabase, campId, role } = await requireWritableCamp();
  if (role !== "director") return;

  const name = field(formData, "name").trim();
  if (!name) return;

  await supabase.from("camps").update({ name }).eq("id", campId);

  revalidatePath("/settings");
  revalidatePath("/", "layout");
}

export async function updateRegistrationPortal(formData: FormData) {
  const { supabase, campId, role } = await requireWritableCamp();
  if (role !== "director") {
    redirect("/settings?error=" + encodeURIComponent("Only directors can change the registration portal link."));
  }

  const result = parsePortalUrl(field(formData, "registration_portal_url"));
  if (!result.ok) {
    redirect("/settings?error=" + encodeURIComponent(result.error));
  }

  const { error } = await supabase
    .from("camps")
    .update({ registration_portal_url: result.url })
    .eq("id", campId);
  if (error) {
    redirect("/settings?error=" + encodeURIComponent("Couldn't save the registration portal link. Please try again."));
  }

  revalidatePath("/settings");
  redirect(
    "/settings?notice=" +
      encodeURIComponent(
        result.url
          ? "Registration portal saved. Replies about forms, payments and accounts will link to it."
          : "Registration portal link removed."
      )
  );
}

export async function inviteMember(formData: FormData) {
  const { supabase, campId, userId, role } = await requireWritableCamp();
  if (role !== "director") {
    redirect("/settings?error=" + encodeURIComponent("Only directors can invite teammates."));
  }

  const email = field(formData, "email").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    redirect("/settings?error=" + encodeURIComponent("Enter a valid email address."));
  }

  const { error } = await supabase.from("camp_invites").insert({
    camp_id: campId,
    email,
    role: "staff",
    invited_by: userId,
  });

  if (error) {
    redirect(
      "/settings?error=" +
        encodeURIComponent(
          error.code === "23505"
            ? "That email has already been invited."
            : "Couldn't create the invite. Please try again."
        )
    );
  }

  revalidatePath("/settings");
  redirect(
    "/settings?notice=" +
      encodeURIComponent(
        `Invite created. Copy the link beside ${email} and send it to them. Only that link, used with that email, lets them in.`
      )
  );
}

export async function revokeInvite(id: string) {
  const { supabase, campId, role } = await requireWritableCamp();
  if (role !== "director") return;

  await supabase
    .from("camp_invites")
    .delete()
    .eq("id", id)
    .eq("camp_id", campId)
    .is("accepted_at", null);

  revalidatePath("/settings");
}

/** Takes away someone's access at once. Their staff record and past messages stay. */
export async function removeMember(memberId: string) {
  // Not requireWritableCamp: a director can always remove someone, even once the trial has ended.
  const { supabase, role } = await requireCamp();
  if (role !== "director") fail("Only directors can remove people.");
  if (!isSupabaseConfigured()) fail("Removing people is switched off in the demo.");
  const { data: removed, error } = await supabase.rpc("remove_member", { p_user: memberId });
  if (error || !removed) fail("Couldn't remove that person. Please try again.");
  saved("Removed. They can't see your camp any more.");
}

/** Lets a member of staff open the parent inbox, or stops them. */
export async function setInboxAccess(memberId: string, allowed: boolean) {
  // Not requireWritableCamp: a director can always take access away.
  const { supabase, campId, role } = allowed ? await requireWritableCamp() : await requireCamp();
  if (role !== "director") fail("Only directors can choose who opens the inbox.");
  if (isSupabaseConfigured()) {
    const { data: changed, error } = await supabase.rpc("set_inbox_access", { p_user: memberId, p_allowed: allowed });
    if (error || !changed) fail("Couldn't change that. Please try again.");
  } else {
    // The demo has no database functions.
    await supabase.from("profiles").update({ inbox_access: allowed }).eq("id", memberId).eq("camp_id", campId);
  }
  revalidatePath("/", "layout");
  saved(allowed ? "Saved. They can now open the inbox." : "Saved. They can't open the inbox any more.");
}

export async function disconnectGmail() {
  const { supabase, campId, role } = await requireWritableCamp();
  if (role !== "director") fail("Only directors can disconnect Gmail.");

  await supabase.from("gmail_accounts").delete().eq("camp_id", campId);

  revalidatePath("/settings");
  revalidatePath("/email-assistant");
  redirect("/settings?notice=" + encodeURIComponent("Gmail disconnected."));
}

export async function disconnectCalendar() {
  const { supabase, campId, role } = await requireWritableCamp();
  if (role !== "director") {
    redirect("/settings?error=" + encodeURIComponent("Only directors can disconnect the calendar."));
  }

  await supabase.from("calendar_accounts").delete().eq("camp_id", campId);
  // Forget the event ids so a later reconnect doesn't try to update events
  // on a calendar we can no longer reach.
  await supabase.from("retreat_groups").update({ google_event_id: null }).eq("camp_id", campId);

  revalidatePath("/settings");
  redirect("/settings?notice=" + encodeURIComponent("Google Calendar disconnected."));
}

/** Who the holding reply points families to for health, meals and payments. */
export async function updateContacts(formData: FormData) {
  const { supabase, campId, role } = await requireWritableCamp();
  if (role !== "director") fail("Only directors can change who families contact.");

  const labels = { health_contact: "Health and medication", dietary_contact: "Meals and allergies", billing_contact: "Payments" };
  const update: Partial<Record<keyof typeof labels, string | null>> = {};
  for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
    const result = parseContact(field(formData, key));
    if (!result.ok) fail(`${labels[key]}: enter an email address or a web link.`);
    update[key] = result.value;
  }
  const { error } = await supabase.from("camps").update(update).eq("id", campId);
  if (error) fail("Couldn't save the contacts. Please try again.");
  saved("Contacts saved. New holding replies will use them.");
}

/** How long to keep the text of private emails once they're dealt with. */
export async function updateRetention(formData: FormData) {
  const { supabase, campId, role } = await requireWritableCamp();
  if (role !== "director") fail("Only directors can change this.");
  const raw = field(formData, "sensitive_retention_days").trim();
  if (!["", "30", "90", "365"].includes(raw)) fail("Choose one of the options.");
  const { error } = await supabase
    .from("camps")
    .update({ sensitive_retention_days: raw ? Number(raw) : null })
    .eq("id", campId);
  if (error) fail("Couldn't save your choice. Please try again.");
  saved(raw ? "Saved. Older private emails are cleared once a day." : "Saved. Private emails will be kept.");
}

export async function clearForwardingLink() {
  const { campId, role } = await requireWritableCamp();
  if (role !== "director") fail("Only directors can change this.");
  // Only the server may change this link, because every director is shown it.
  const { error } = await createServerStore().from("camps").update({ forwarding_confirm_url: null }).eq("id", campId);
  if (error) fail("Couldn't save that. Please try again.");
  saved("Done. New emails will arrive in your inbox.");
}

/** Cancels the plan and deletes the camp. Works after the trial has ended too. */
export async function deleteCamp(formData: FormData) {
  if (!isSupabaseConfigured()) fail("Deleting is switched off in the demo.");
  const { supabase, campId, role } = await requireCamp();
  const admin = createAdminClient();

  const result = await closeCamp(role, field(formData, "confirm_name"), {
    async camp() {
      const { data } = await admin
        .from("camps")
        .select("name, stripe_subscription_id, subscription_status")
        .eq("id", campId)
        .maybeSingle();
      if (!data) return null;
      const live = data.stripe_subscription_id && data.subscription_status !== "canceled";
      return { name: data.name, subscriptionId: live ? data.stripe_subscription_id : null };
    },
    async memberIds() {
      const { data, error } = await admin.from("profiles").select("id").eq("camp_id", campId);
      if (error) throw new Error("Couldn't list the camp's people");
      return data.map((p) => p.id);
    },
    async cancelSubscription(id) {
      if (!isStripeConfigured()) throw new Error("Billing isn't set up");
      await getStripe().subscriptions.cancel(id);
    },
    revokeGoogle: () => revokeGoogleAccess(campId),
    async deleteCamp() {
      const { error } = await admin.from("camps").delete().eq("id", campId);
      if (error) throw new Error("Couldn't delete the camp");
    },
    async deleteLogin(userId) {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) throw new Error("Couldn't delete a sign-in");
    },
  });
  if (!result.ok) fail(result.error);
  if (result.loginsLeft > 0) console.error(`Camp deleted; ${result.loginsLeft} sign-in(s) still to remove by hand`);
  await supabase.auth.signOut();
  redirect("/login?notice=" + encodeURIComponent("Your camp and all its records have been deleted."));
}
