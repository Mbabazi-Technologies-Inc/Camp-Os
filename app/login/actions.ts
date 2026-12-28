"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { DEMO_COOKIE, DEMO_VIEW_AS_COOKIE } from "@/lib/demo/client";
import { resetDemoData } from "@/lib/demo/store";
import { field } from "@/lib/form";
import { invitePath, parseInviteToken } from "@/lib/invite";
import { appOrigin } from "@/lib/origin";
import { MIN_PASSWORD } from "@/lib/password";
import { safePath } from "@/lib/safe-path";
import { SETUP_DISMISS_COOKIE } from "@/lib/setup-checklist";
import { withSaved } from "@/lib/saved";

// Without a database the app runs on sample data; this cookie stands in for
// a session so the login screen is still part of the walkthrough.
async function startDemoSession() {
  const cookieStore = await cookies();
  cookieStore.set(DEMO_COOKIE, "1", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

/** Back to the invite, or to the sign-up form when there wasn't one. */
function failSignUp(invite: string | null, message: string): never {
  if (invite) redirect(`${invitePath(invite)}?error=${encodeURIComponent(message)}`);
  fail("signup", "", message);
}

function fail(mode: string, redirectTo: string, message: string): never {
  const params = new URLSearchParams({ mode, error: message });
  if (redirectTo) params.set("redirectTo", redirectTo);
  redirect(`/login?${params.toString()}`);
}

export async function signIn(formData: FormData) {
  if (!isSupabaseConfigured()) {
    await startDemoSession();
    redirect("/dashboard");
  }

  const email = field(formData, "email").trim();
  const password = field(formData, "password");
  const redirectTo = safePath(field(formData, "redirectTo"));

  if (!email || !password) {
    fail("signin", redirectTo, "Enter your email and password.");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    fail("signin", redirectTo, error.message);
  }

  redirect(redirectTo);
}

export async function signUp(formData: FormData) {
  if (!isSupabaseConfigured()) {
    await startDemoSession();
    redirect("/dashboard");
  }

  const email = field(formData, "email").trim();
  const password = field(formData, "password");
  const fullName = field(formData, "fullName").trim();
  const campName = field(formData, "campName").trim();
  const invite = parseInviteToken(field(formData, "invite"));

  if (!email || !password) {
    failSignUp(invite, "Enter your email and password.");
  }
  if (password.length < MIN_PASSWORD) {
    failSignUp(invite, `Use a password of at least ${MIN_PASSWORD} characters.`);
  }

  const supabase = await createClient();
  // The handle_new_user trigger reads these. It joins the invited camp when the
  // token and the email both match, or creates a camp with this name.
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName, camp_name: campName, ...(invite && { invite_token: invite }) },
      emailRedirectTo: `${await appOrigin()}/auth/confirm?next=/dashboard`,
    },
  });

  if (error) {
    failSignUp(invite, error.message);
  }

  if (!data.session) {
    // Email confirmation is required before a session exists.
    redirect(
      `/login?mode=signin&notice=${encodeURIComponent(
        "Account created. Check your email to confirm, then sign in."
      )}`
    );
  }

  redirect("/dashboard");
}

/** Emails a link for choosing a new password. Says the same thing whether or not the address has an account. */
export async function requestPasswordReset(formData: FormData) {
  if (!isSupabaseConfigured()) redirect("/login");
  const email = field(formData, "email").trim();
  if (!email) redirect("/login/reset?error=" + encodeURIComponent("Enter your email."));
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${await appOrigin()}/auth/confirm?next=/settings/password`,
  });
  if (error?.status === 429) {
    redirect("/login/reset?error=" + encodeURIComponent("Please wait a minute before asking for another link."));
  }
  redirect("/login/reset?sent=1");
}

export async function signOut() {
  if (!isSupabaseConfigured()) {
    const cookieStore = await cookies();
    cookieStore.delete(DEMO_COOKIE);
    cookieStore.delete(DEMO_VIEW_AS_COOKIE);
    redirect("/login");
  }

  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/** Demo only: see the app as one staff member sees it ("" goes back to the director). */
export async function setDemoViewAs(formData: FormData) {
  if (isSupabaseConfigured()) return;
  const staffId = field(formData, "staff_id").trim();
  const cookieStore = await cookies();
  if (staffId) {
    cookieStore.set(DEMO_VIEW_AS_COOKIE, staffId, { httpOnly: true, sameSite: "lax", path: "/" });
  } else {
    cookieStore.delete(DEMO_VIEW_AS_COOKIE);
  }
  redirect(staffId ? "/tasks" : "/tasks/team");
}

/** Demo only: puts the made-up camp back to how it started, ready for the next demo. */
export async function restartDemo() {
  if (isSupabaseConfigured()) return;
  resetDemoData();
  const jar = await cookies();
  jar.delete(DEMO_VIEW_AS_COOKIE);
  jar.delete(SETUP_DISMISS_COOKIE);
  revalidatePath("/", "layout");
  redirect(withSaved("/dashboard", "The demo is back to the start"));
}
