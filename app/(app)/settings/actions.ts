"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWritableCamp } from "@/lib/auth";
import { field } from "@/lib/form";
import { brand } from "@/lib/brand";
import { parsePortalUrl } from "@/lib/registration-portal";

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
        `Invite created. When ${email} signs up for ${brand.name} with that email, they'll join your camp automatically.`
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

export async function disconnectGmail() {
  const { supabase, campId } = await requireWritableCamp();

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
