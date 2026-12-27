import Link from "next/link";
import { emailHeading, isPersonalEmail } from "@/lib/email-heading";
import { formatRelativeTime } from "@/lib/dates";
import type { Database } from "@/lib/supabase/database.types";

type Draft = Database["public"]["Tables"]["email_drafts"]["Row"];

/** One email in a list: who, what they want, and whether the reply is ready. */
export function EmailRow({ draft }: { draft: Draft }) {
  const personal = isPersonalEmail(draft);
  const needsYou = personal || Boolean(draft.draft_problem) || draft.category === "medical" || draft.urgency === "urgent";
  const state =
    draft.status === "approved"
      ? "Replied"
      : draft.status === "dismissed"
        ? "No reply needed"
        : needsYou
          ? personal ? "Private, needs you" : draft.draft_problem ? "Needs a reply from you" : "Needs you"
          : draft.group_enquiry
            ? "Group booking"
            : "Ready to check";
  return (
    <Link
      href={`/email-assistant/${draft.id}`}
      className="group flex flex-wrap items-baseline justify-between gap-x-5 gap-y-0.5 py-4"
    >
      <span className="min-w-0 max-w-full flex-1 basis-64">
        <span className="block font-bold group-hover:underline">{draft.sender_name || draft.sender_email || "Unknown sender"}</span>
        <span className="line-clamp-2 [overflow-wrap:anywhere]">{emailHeading(draft)}</span>
      </span>
      <span className="shrink-0 text-[15px] text-muted">
        <span className={`font-semibold ${needsYou && draft.status === "pending" ? "text-danger" : ""}`}>{state}</span>, {formatRelativeTime(draft.created_at)}
      </span>
    </Link>
  );
}
