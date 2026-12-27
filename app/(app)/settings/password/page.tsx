import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireCamp } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { field } from "@/lib/form";
import { MIN_PASSWORD } from "@/lib/password";
import { BackLink } from "@/components/ui/Detail";
import { Input, Label } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";

export const metadata: Metadata = { title: "Choose a new password" };

export const dynamic = "force-dynamic";

async function changePassword(formData: FormData) {
  "use server";
  if (!isSupabaseConfigured()) redirect("/settings");
  const { supabase } = await requireCamp();
  const fail = (message: string): never => redirect("/settings/password?error=" + encodeURIComponent(message));
  const password = field(formData, "password");
  if (password.length < MIN_PASSWORD) fail(`Use at least ${MIN_PASSWORD} characters.`);
  if (password !== field(formData, "again")) fail("Those two passwords don't match.");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) fail(error.message);
  redirect("/settings?notice=" + encodeURIComponent("Your password is changed."));
}

export default async function PasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!isSupabaseConfigured()) redirect("/settings");
  const { error } = await searchParams;
  await requireCamp();
  return (
    <div className="max-w-xl">
      <BackLink href="/settings" label="Settings" />
      <PageHeader title="Choose a new password" />
      <Notice error={error} />
      <form action={changePassword} className="space-y-4 rounded-3xl bg-surface p-5 md:p-8">
        <div>
          <Label htmlFor="password">New password, at least {MIN_PASSWORD} characters</Label>
          <Input id="password" name="password" type="password" autoComplete="new-password" minLength={MIN_PASSWORD} required />
        </div>
        <div>
          <Label htmlFor="again">The same password again</Label>
          <Input id="again" name="again" type="password" autoComplete="new-password" minLength={MIN_PASSWORD} required />
        </div>
        <SubmitButton variant="main" size="lg" pendingText="Saving...">Save password</SubmitButton>
      </form>
    </div>
  );
}
