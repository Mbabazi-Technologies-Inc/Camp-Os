import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireCamp } from "@/lib/auth";
import { buildSample } from "@/lib/sample-export";
import { SamplePicker } from "@/components/settings/SamplePicker";
import { BackLink } from "@/components/ui/Detail";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "Share sample emails" };

export const dynamic = "force-dynamic";

/** How many recent emails to choose from. */
const RECENT = 60;

export default async function SamplePage() {
  const { supabase, campId, role } = await requireCamp();
  if (role !== "director") redirect("/settings");

  const [emails, campers, guardians, staff, members] = await Promise.all([
    supabase
      .from("email_drafts")
      .select("id, original_email, subject, sender_name, sender_email, sensitive_kinds, body_removed_at")
      .eq("camp_id", campId)
      .order("created_at", { ascending: false })
      .limit(RECENT),
    supabase.from("campers").select("first_name, last_name").eq("camp_id", campId),
    supabase.from("guardians").select("first_name, last_name").eq("camp_id", campId),
    supabase.from("staff").select("first_name, last_name").eq("camp_id", campId),
    supabase.from("profiles").select("full_name").eq("camp_id", campId),
  ]);
  // Without the camp's names some could be missed, so stop rather than guess.
  if ([emails, campers, guardians, staff, members].some((r) => r.error)) throw new Error("Couldn't prepare the sample");

  const people = [
    ...[...(campers.data ?? []), ...(guardians.data ?? []), ...(staff.data ?? [])].flatMap((p) => [p.first_name, p.last_name]),
    ...(members.data ?? []).map((m) => m.full_name),
  ];
  const sample = buildSample(emails.data ?? [], people);

  return (
    <div className="max-w-3xl">
      <BackLink href="/settings" label="Settings" />
      <PageHeader
        title="Share sample emails"
        description="Real questions help us improve replies. Choose some emails, check that no one can be recognized, and download a file. We only see it if you send it to us."
      />
      {sample.length === 0 ? (
        <section className="rounded-3xl bg-surface">
          <EmptyState title="No emails to share yet" description="Once a few parent emails have come in, you can choose from them here. Private emails are never included." />
        </section>
      ) : (
        <SamplePicker emails={sample} />
      )}
    </div>
  );
}
