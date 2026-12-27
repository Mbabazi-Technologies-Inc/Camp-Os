import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requestPasswordReset } from "../actions";
import { PublicPage } from "@/components/PublicPage";
import { Input, Label } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Reset your password" };

export const dynamic = "force-dynamic";

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  if (!isSupabaseConfigured()) redirect("/login");
  const { sent, error } = await searchParams;
  return (
    <PublicPage title={sent ? "Check your email" : "Reset your password"}>
      <Notice error={error} />
      {sent ? (
        <p>If that address has an account, a link is on its way. Open it on this device to choose a new password.</p>
      ) : (
        <form action={requestPasswordReset} className="max-w-md space-y-4">
          <div>
            <Label htmlFor="email">Your email</Label>
            <Input id="email" name="email" type="email" autoComplete="email" required className="!h-13" />
          </div>
          <SubmitButton variant="main" size="lg" pendingText="Sending...">Email me a link</SubmitButton>
        </form>
      )}
      <p className="mt-6"><Link href="/login" className="font-semibold underline underline-offset-4">Back to sign in</Link></p>
    </PublicPage>
  );
}
