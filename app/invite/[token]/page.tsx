import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { signOut, signUp } from "@/app/login/actions";
import { PublicPage } from "@/components/PublicPage";
import { Input, Label } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { isSupabaseConfigured } from "@/lib/env";
import { field } from "@/lib/form";
import { invitePath, parseInviteToken } from "@/lib/invite";
import { MIN_PASSWORD } from "@/lib/password";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Join your camp", referrer: "no-referrer", robots: { index: false } };

export const dynamic = "force-dynamic";

/**
 * For a login that already exists. The new password comes first: if someone
 * else registered this address before its owner did, their password and their
 * sign-in stop working before the camp opens.
 */
async function joinCamp(rawToken: string, formData: FormData) {
  "use server";
  const token = parseInviteToken(rawToken);
  if (!token || !isSupabaseConfigured()) redirect("/login");
  const fail = (message: string): never => redirect(`${invitePath(token)}?error=${encodeURIComponent(message)}`);
  const password = field(formData, "password");
  if (password.length < MIN_PASSWORD) fail(`Use at least ${MIN_PASSWORD} characters.`);

  const supabase = await createClient();
  const { error: passwordError } = await supabase.auth.updateUser({ password });
  if (passwordError) fail(passwordError.message);
  const { data: joined, error } = await supabase.rpc("accept_invite", { p_token: token });
  if (error) fail("Couldn't join just now. Please try again.");
  if (!joined) fail("This link was cancelled, already used, or meant for another email address. Ask your camp director for a new one.");
  redirect("/dashboard");
}

export default async function InvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const token = parseInviteToken((await params).token);
  const { error } = await searchParams;
  if (!token) {
    return (
      <PublicPage title="This link isn't complete">
        <p>Check that you copied all of it, or ask your camp director to send it again.</p>
      </PublicPage>
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <PublicPage title="Join your camp">
        <Notice error={error} />
        <p className="mb-6">Create your account with the email address your camp director invited. This link only works with that one.</p>
        <form action={signUp} className="max-w-md space-y-4">
          <input type="hidden" name="invite" value={token} />
          <div>
            <Label htmlFor="fullName">Your name</Label>
            <Input id="fullName" name="fullName" autoComplete="name" required className="!h-13" />
          </div>
          <div>
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" autoComplete="email" required className="!h-13" />
          </div>
          <div>
            <Label htmlFor="password">Password, at least {MIN_PASSWORD} characters</Label>
            <Input id="password" name="password" type="password" autoComplete="new-password" minLength={MIN_PASSWORD} required className="!h-13" />
          </div>
          <SubmitButton variant="main" size="lg" pendingText="Creating...">Create account</SubmitButton>
        </form>
        <p className="mt-6">
          Already have an account?{" "}
          <Link href={`/login?redirectTo=${encodeURIComponent(invitePath(token))}`} className="font-semibold underline underline-offset-4">Sign in</Link>
        </p>
      </PublicPage>
    );
  }

  const { data: profile } = await supabase.from("profiles").select("camp_id").eq("id", user.id).maybeSingle();
  if (profile?.camp_id) {
    return (
      <PublicPage title="You already belong to a camp">
        <p>You&apos;re signed in as {user.email}, and each account can belong to one camp. To use this invite, sign out and use the address it was made for.</p>
        <div className="mt-6 flex flex-wrap items-center gap-5">
          <Link href="/dashboard" className="font-semibold underline underline-offset-4">Go to your camp</Link>
          <form action={signOut}><SubmitButton variant="secondary" pendingText="Signing out...">Sign out</SubmitButton></form>
        </div>
      </PublicPage>
    );
  }

  return (
    <PublicPage title="Join your camp">
      <Notice error={error} />
      <p className="mb-6">You&apos;re signed in as {user.email}. Choose a new password to finish. It makes sure nobody else can use this account.</p>
      <form action={joinCamp.bind(null, token)} className="max-w-md space-y-4">
        <div>
          <Label htmlFor="password">New password, at least {MIN_PASSWORD} characters</Label>
          <Input id="password" name="password" type="password" autoComplete="new-password" minLength={MIN_PASSWORD} required className="!h-13" />
        </div>
        <SubmitButton variant="main" size="lg" pendingText="Joining...">Join camp</SubmitButton>
      </form>
    </PublicPage>
  );
}
