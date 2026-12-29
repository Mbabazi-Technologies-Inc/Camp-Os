import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireInbox } from "@/lib/auth";
import { deleteEmailDraft, regenerateDraft, saveEmailDraft } from "../actions";
import { BackLink } from "@/components/ui/Detail";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { CopyButton } from "@/components/email/CopyButton";
import { DraftSources } from "@/components/email/DraftSources";
import { EmailCheck } from "@/components/email/EmailCheck";
import { copiedMessage, senderLine } from "@/lib/email-sender";
import { emailHeading, isPersonalEmail } from "@/lib/email-heading";
import { formatDateRange, formatDueDate, formatRelativeTime } from "@/lib/dates";

export const metadata: Metadata = { title: "Check a reply" };

export const dynamic = "force-dynamic";

export default async function EmailDraftPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; copied?: string }>;
}) {
  const { id } = await params;
  const { error, copied } = await searchParams;
  const { supabase, campId } = await requireInbox();
  const { data: draft } = await supabase
    .from("email_drafts")
    .select("*")
    .eq("id", id)
    .eq("camp_id", campId)
    .maybeSingle();

  if (!draft) notFound();

  const who = draft.sender_name || draft.sender_email || "Someone";
  const from = [senderLine(draft) ?? "Pasted email", draft.subject, formatRelativeTime(draft.created_at)]
    .filter(Boolean)
    .join(", ");
  const personal = isPersonalEmail(draft);
  const heading = draft.body_removed_at ? emailHeading(draft) : personal ? `${who} needs a personal reply` : emailHeading(draft);
  const reply = draft.edited_draft ?? draft.ai_draft ?? "";

  if (draft.status !== "pending") {
    return (
      <div className="mx-auto max-w-3xl">
        <BackLink href="/email-assistant" label="Inbox" />
        <h1 className="text-[30px] font-bold leading-[1.1] tracking-[-0.03em] [overflow-wrap:anywhere] md:text-[44px]">{heading}</h1>
        <p className="mt-2 font-medium text-muted">{from}</p>
        {draft.approved_at && (
          <p className="mt-1 text-muted">
            Approved{draft.approved_by_name ? ` by ${draft.approved_by_name}` : ""}, {formatRelativeTime(draft.approved_at)}
          </p>
        )}
        {draft.body_removed_at && (
          <p className="mt-6 rounded-3xl bg-surface p-5 md:p-8">
            The text of this private email was removed, as your camp chose in Settings.
          </p>
        )}
        {draft.status === "approved" && !draft.body_removed_at && (
          <section className="mt-6 rounded-3xl bg-surface p-5 md:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">Your reply</h2>
              <CopyButton text={reply} />
            </div>
            <p className="mt-3 whitespace-pre-wrap text-[17px] leading-relaxed [overflow-wrap:anywhere]">{reply}</p>
            <DraftSources sources={draft.ai_sources} />
          </section>
        )}
        {draft.retreat_group_id && (
          <p className="mt-4 rounded-3xl bg-surface p-5 font-medium md:px-8">
            This became a booking.{" "}
            <Link href={`/groups/${draft.retreat_group_id}`} className="font-bold underline underline-offset-4">Open it in Groups</Link>
          </p>
        )}
        {!draft.body_removed_at && (
          <section className="mt-6 px-1">
            <h2 className="font-bold">Their email</h2>
            <p className="mt-2 whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]">{draft.original_email}</p>
          </section>
        )}
        <form action={deleteEmailDraft.bind(null, draft.id)} className="mt-6">
          <ConfirmButton confirmMessage="Delete this email and its reply? This can't be undone." variant="ghost" className="text-danger">
            Delete
          </ConfirmButton>
        </form>
      </div>
    );
  }

  const [{ data: waiting }, { data: groups }, { data: copiedDraft }] = await Promise.all([
    supabase
      .from("email_drafts")
      .select("id, created_at")
      .eq("camp_id", campId)
      .eq("status", "pending")
      .order("created_at", { ascending: false }),
    draft.group_enquiry && !draft.retreat_group_id
      ? supabase
          .from("retreat_groups")
          .select("id, name, arrival_date, departure_date, status")
          .eq("camp_id", campId)
          .neq("status", "cancelled")
      : Promise.resolve({ data: [] }),
    copied
      ? supabase
          .from("email_drafts")
          .select("sender_name, sender_email, subject")
          .eq("id", copied)
          .eq("camp_id", campId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const queue = waiting ?? [];
  const index = Math.max(0, queue.findIndex((d) => d.id === draft.id));
  const next = queue.length > 1 ? queue[(index + 1) % queue.length] : null;

  return (
    <EmailCheck
      key={`${draft.id}-${draft.updated_at}`}
      heading={heading}
      email={draft.original_email}
      from={from}
      reply={reply}
      category={draft.category ?? "other"}
      urgency={draft.urgency ?? "medium"}
      isGmail={draft.source === "gmail"}
      personal={personal}
      problem={draft.draft_problem}
      medical={draft.category === "medical"}
      sources={draft.ai_sources}
      task={
        draft.suggested_task_title && !draft.suggested_task_accepted
          ? {
              title: draft.suggested_task_title,
              due: draft.suggested_task_due ? formatDueDate(draft.suggested_task_due).label : null,
            }
          : null
      }
      enquiry={draft.retreat_group_id ? null : draft.group_enquiry}
      bookings={(groups ?? []).map((g) => ({ ...g, when: formatDateRange(g.arrival_date, g.departure_date) }))}
      position={index + 1}
      total={Math.max(1, queue.length)}
      skipHref={next ? `/email-assistant/${next.id}` : null}
      error={error}
      copied={copiedDraft ? copiedMessage(copiedDraft) : null}
      save={saveEmailDraft.bind(null, draft.id)}
      rewrite={regenerateDraft.bind(null, draft.id)}
      remove={deleteEmailDraft.bind(null, draft.id)}
    />
  );
}
