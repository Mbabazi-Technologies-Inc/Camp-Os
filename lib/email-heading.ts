import { SENSITIVE_LABEL } from "@/lib/ai/sensitive";

interface EmailLike {
  sensitive_kinds?: string[] | null;
  body_removed_at?: string | null;
  ai_summary: string | null;
  subject: string | null;
  original_email: string;
}

/** One line on what an email is about, the same everywhere it's listed. */
export function emailHeading({ ai_summary, subject, original_email, body_removed_at }: EmailLike): string {
  if (body_removed_at) return "Private email, text removed";
  // Private emails are named by their subject; the summary only explains the hold.
  if (ai_summary?.startsWith(SENSITIVE_LABEL)) return subject || "Needs a personal reply";
  return ai_summary || subject || original_email.trim().replace(/\s+/g, " ").slice(0, 80);
}

/** True when a person has to write this one: the AI never saw it. */
export function isPersonalEmail({ ai_summary, sensitive_kinds }: Pick<EmailLike, "ai_summary" | "sensitive_kinds">): boolean {
  return Boolean(sensitive_kinds?.length || ai_summary?.startsWith(SENSITIVE_LABEL));
}
