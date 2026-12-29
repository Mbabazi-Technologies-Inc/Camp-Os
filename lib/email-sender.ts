interface Sender {
  sender_name: string | null;
  sender_email: string | null;
}

/** Who an email is from, with both the name and the address when we have them. */
export function senderLine({ sender_name, sender_email }: Sender): string | null {
  const parts = [sender_name?.trim(), sender_email?.trim()].filter(Boolean);
  return [...new Set(parts)].join(", ") || null;
}

/** Tells the person whose email a copied reply belongs in, so it can't go to the wrong family. */
export function copiedMessage(draft: Sender & { subject: string | null }): string {
  const sender = senderLine(draft);
  if (sender) return `Copied. Paste it into your reply to ${sender}`;
  const subject = draft.subject?.trim();
  return subject ? `Copied. Paste it into your reply about "${subject}"` : "Copied. Paste it into your reply to the email you just checked";
}
