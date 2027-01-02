import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOut } from "@/app/login/actions";
import { Problem } from "@/components/ui/Problem";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "No access" };

export const dynamic = "force-dynamic";

/** For someone who can sign in but whose access to the camp has ended. */
export default async function NoAccessPage() {
  const supabase = await createClient();
  const { data: camps } = await supabase.from("camps").select("id");
  if (camps?.length) redirect("/dashboard");
  return (
    <Problem
      title="You don't have access to a camp"
      action={
        <form action={signOut}>
          <SubmitButton pendingText="Signing out...">Sign out</SubmitButton>
        </form>
      }
    >
      If you were invited, open the invite link your camp director gave you. If your access has ended and you still work there, ask
      them to update your staff record or invite you again.
    </Problem>
  );
}
