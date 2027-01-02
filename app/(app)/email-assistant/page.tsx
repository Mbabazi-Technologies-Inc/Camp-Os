import type { Metadata } from "next";
import Link from "next/link";
import { requireInbox } from "@/lib/auth";
import { syncGmailInbox } from "./actions";
import { formatRelativeTime } from "@/lib/dates";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { LinkButton } from "@/components/ui/Button";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { isPersonalEmail } from "@/lib/email-heading";
import { EmailRow } from "@/components/email/EmailRow";
import { CopiedNotice } from "@/components/email/CopiedNotice";
import { copiedMessage } from "@/lib/email-sender";

export const metadata: Metadata = { title: "Inbox" };

export const dynamic = "force-dynamic";

export default async function EmailAssistantPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string; show?: string; copied?: string }>;
}) {
  const { notice, error, show, copied } = await searchParams;
  const { supabase, campId } = await requireInbox();

  const [{ data: pending }, { data: history }, { data: gmailAccount }] = await Promise.all([
    supabase.from("email_drafts").select("*").eq("camp_id", campId).eq("status", "pending").order("created_at", { ascending: false }),
    supabase
      .from("email_drafts")
      .select("*")
      .eq("camp_id", campId)
      .neq("status", "pending")
      .order("updated_at", { ascending: false })
      .limit(20),
    supabase.from("gmail_accounts").select("email, last_synced_at").eq("camp_id", campId).maybeSingle(),
  ]);
  const all = pending ?? [];
  const privateCount = all.filter(isPersonalEmail).length;
  const onlyPrivate = show === "private";
  const waiting = onlyPrivate ? all.filter(isPersonalEmail) : all;
  const copiedDraft = copied ? (history ?? []).find((d) => d.id === copied) : undefined;
  const done = onlyPrivate ? (history ?? []).filter(isPersonalEmail) : (history ?? []);

  return (
    <div>
      <PageHeader
        title="Inbox"
        description="Every reply waits here for your OK. Nothing is ever sent for you."
        action={
          <div className="flex flex-wrap gap-2.5 max-md:[&_a]:px-5 max-md:[&_a]:text-base">
            {waiting.length > 0 && (
              <LinkButton href={`/email-assistant/${waiting[0].id}`} variant="main" size="lg">Start checking</LinkButton>
            )}
            <LinkButton href="/email-assistant/new" variant={waiting.length ? "secondary" : "main"} size="lg">Paste an email</LinkButton>
          </div>
        }
      />

      <CopiedNotice message={copiedDraft ? copiedMessage(copiedDraft) : null} />
      {notice && <p role="status" className="mb-5 rounded-2xl bg-surface px-4 py-3 font-medium">{notice}</p>}
      {error && <p role="alert" className="mb-5 rounded-2xl bg-danger-soft px-4 py-3 font-medium text-danger">{error}</p>}

      <Card className="mb-10 px-5 py-5 md:px-8 md:py-6">
        <SectionHeading title="Waiting for a reply" count={waiting.length} />
        {(privateCount > 0 || onlyPrivate) && (
          <nav aria-label="Filter emails" className="mb-2 flex flex-wrap gap-2">
            {[
              { href: "/email-assistant", label: "All", on: !onlyPrivate },
              { href: "/email-assistant?show=private", label: `Private, not sent to AI (${privateCount})`, on: onlyPrivate },
            ].map((tab) => (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={tab.on ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-full px-4 font-semibold ${tab.on ? "bg-primary text-white" : "bg-surface-muted"}`}
              >
                {tab.label}
              </Link>
            ))}
          </nav>
        )}
        {waiting.length > 0 ? (
          <div className="divide-y divide-border">
            {waiting.map((draft) => <EmailRow key={draft.id} draft={draft} />)}
          </div>
        ) : (
          <EmptyState title="All caught up" description={onlyPrivate ? "No private emails are waiting." : "Nobody is waiting for a reply."} />
        )}
      </Card>

      {done.length > 0 && (
        <section className="mb-10 px-1 md:px-8">
          <SectionHeading title="Done" />
          <div className="divide-y divide-border">
            {done.map((draft) => <EmailRow key={draft.id} draft={draft} />)}
          </div>
        </section>
      )}

      {gmailAccount ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-1 md:px-8">
          <p>
            <span className="font-bold">{gmailAccount.email}</span>{" "}
            <span className="text-muted">
              {gmailAccount.last_synced_at ? `checked ${formatRelativeTime(gmailAccount.last_synced_at)}` : "not checked yet"}
            </span>
          </p>
          <form action={syncGmailInbox}>
            <SubmitButton pendingText="Checking..." variant="secondary">Check for new emails</SubmitButton>
          </form>
        </div>
      ) : (
        <p className="px-1 text-muted md:px-8">
          Tired of pasting?{" "}
          <Link href="/settings" className="font-semibold text-foreground underline underline-offset-4">Set up email forwarding in Settings</Link>.
        </p>
      )}
    </div>
  );
}
