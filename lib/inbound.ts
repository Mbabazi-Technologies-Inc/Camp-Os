// Email that a camp forwards in. One file reads the mail provider's format
// (Postmark inbound JSON), so another provider can be swapped in here. No Next
// or Supabase imports, so it can be unit-tested. Never log what's in these.

import { timingSafeEqual } from "node:crypto";
import { decodeEntities } from "@/lib/kb-import";

/** Longest email we keep. A long parent email is a few thousand characters. */
export const MAX_EMAIL_CHARS = 50_000;

export interface InboundEmail {
  /** Every address it was sent to, lower case. */
  recipients: string[];
  fromName: string | null;
  fromEmail: string | null;
  subject: string | null;
  body: string;
  /** Stays the same if the provider delivers the email twice. */
  messageId: string | null;
  /** An out-of-office or similar automatic message, or marked as spam. */
  automatic: boolean;
  /** The provider checked the signature: it really came from the "From" domain. */
  senderVerified: boolean;
}

type Json = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value : "");
const list = (value: unknown): Json[] =>
  Array.isArray(value) ? value.filter((v): v is Json => typeof v === "object" && v !== null) : [];

/** Plain text of an HTML-only email, with its paragraphs kept. */
export function htmlToText(html: string): string {
  let rest = html.slice(0, 300_000);
  // Drop style and script blocks one at a time; an unclosed one drops the rest.
  for (const tag of ["style", "script", "title"]) {
    const kept: string[] = [];
    const lower = rest.replace(/[A-Z]+/g, (m) => m.toLowerCase());
    let at = 0;
    for (;;) {
      const open = lower.indexOf(`<${tag}`, at);
      if (open === -1) break;
      kept.push(rest.slice(at, open));
      const close = lower.indexOf(`</${tag}`, open);
      if (close === -1) {
        at = rest.length;
        break;
      }
      at = close + tag.length + 3;
    }
    kept.push(rest.slice(at));
    rest = kept.join("");
  }
  return decodeEntities(
    rest
      .replace(/[\r\n\t ]+/g, " ")
      .replace(/<br\b[^<>]*>/gi, "\n")
      .replace(/<\/(p|div|tr|li|h[1-6]|table|blockquote)\b[^<>]*>/gi, "\n")
      .replace(/<li\b[^<>]*>/gi, "- ")
      .replace(/<\/?[a-z!][^<>]*>/gi, "")
  )
    .split("\n")
    .map((line) => line.replace(/[ \u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Reads a Postmark inbound webhook. Null when it isn't one. */
export function parseInbound(payload: unknown): InboundEmail | null {
  if (typeof payload !== "object" || payload === null) return null;
  const mail = payload as Json;
  const from = (mail.FromFull ?? {}) as Json;
  const headers = new Map(list(mail.Headers).map((h) => [text(h.Name).toLowerCase(), text(h.Value)]));

  // When an inbox forwards automatically, "To" is still the camp's own address
  // and ours is only in OriginalRecipient.
  const recipients = [
    text(mail.OriginalRecipient),
    ...[mail.ToFull, mail.CcFull, mail.BccFull].flatMap((group) => list(group).map((r) => text(r.Email))),
  ]
    .map((address) => address.trim().toLowerCase())
    .filter(Boolean);
  if (recipients.length === 0) return null;

  const body = (text(mail.TextBody).trim() || htmlToText(text(mail.HtmlBody))).slice(0, MAX_EMAIL_CHARS);
  const autoSubmitted = (headers.get("auto-submitted") ?? "no").toLowerCase();
  // Postmark adds SpamAssassin's results. DKIM_VALID_AU means signed by the "From"
  // domain itself. A sender could add this header too, so every copy must agree.
  const checks = list(mail.Headers).filter((h) => text(h.Name).toLowerCase() === "x-spam-tests");
  const senderVerified =
    checks.length > 0 && checks.every((h) => text(h.Value).split(/[\s,]+/).includes("DKIM_VALID_AU"));
  const email: InboundEmail = {
    recipients: [...new Set(recipients)],
    fromName: text(from.Name).trim() || null,
    fromEmail: (text(from.Email) || text(mail.From)).trim().toLowerCase() || null,
    subject: text(mail.Subject).trim().slice(0, 500) || null,
    body,
    messageId: (headers.get("message-id") || text(mail.MessageID)).trim().slice(0, 500) || null,
    automatic: autoSubmitted.startsWith("auto-replied") || /^yes/i.test(headers.get("x-spam-status") ?? ""),
    senderVerified,
  };
  return unwrapForward(email);
}

/**
 * An email someone forwarded by hand ("Fwd: ...") comes from the person who
 * pressed Forward. Find the family's own name, address and words inside it.
 */
export function unwrapForward(email: InboundEmail): InboundEmail {
  if (!/^\s*(fwd?|fw)\s*:/i.test(email.subject ?? "")) return email;
  const lines = email.body.split(/\r?\n/);
  const start = lines.findIndex((line) =>
    /^\s*(-{2,}\s*(forwarded|original) message\s*-{2,}|begin forwarded message:)\s*$/i.test(line)
  );
  // Outlook has no marker, only the block of "From:", "Sent:", "To:" lines.
  let i = start >= 0 ? start + 1 : lines.findIndex((line) => /^\s*\*?from:\*?\s+\S/i.test(line));
  if (i < 0) return email;

  const found: Record<string, string> = {};
  for (; i < lines.length; i++) {
    const line = lines[i].trim();
    const header = line.match(/^\*?(from|date|sent|subject|to|cc|reply-to):\*?\s*(.*)$/i);
    if (header) found[header[1].toLowerCase()] = header[2].trim();
    else if (line && Object.keys(found).length > 0) break;
    else if (line) return email;
  }
  if (!found.from) return email;
  const address = found.from.match(/[^\s<>"'[\](),;:]+@[^\s<>"'[\](),;:]+/)?.[0]?.toLowerCase() ?? null;
  const name = found.from.replace(/[<[(].*$/, "").replace(/["']/g, "").trim();
  const body = lines.slice(i).join("\n").trim();
  if (!body) return email;
  return {
    ...email,
    fromName: name && !name.includes("@") ? name : null,
    fromEmail: address,
    // The signature was the forwarder's, not this person's.
    senderVerified: false,
    subject: found.subject || (email.subject ?? "").replace(/^\s*(fwd?|fw)\s*:\s*/i, "") || null,
    body,
  };
}

/**
 * Gmail checks that you own an address before forwarding to it, by emailing a
 * link there. Returns that link, only if the email really came from Google and the
 * link goes there. Otherwise a stranger could have the director approve their inbox.
 */
export function gmailConfirmLink(email: InboundEmail): string | null {
  if (email.fromEmail !== "forwarding-noreply@google.com" || !email.senderVerified) return null;
  for (const match of email.body.matchAll(/https:\/\/[^\s<>"')]+/g)) {
    try {
      const url = new URL(match[0]);
      if (["mail.google.com", "mail-settings.google.com"].includes(url.hostname) && /\/vf-/.test(url.pathname)) {
        return url.toString();
      }
    } catch {
      // Not a link after all.
    }
  }
  return null;
}

/** The camp part of any recipient at our inbound domain ("pines-1a2b@in.example" gives "pines-1a2b"). */
export function campAddresses(email: InboundEmail, domain: string): string[] {
  const suffix = `@${domain.trim().toLowerCase()}`;
  return email.recipients
    .filter((address) => address.endsWith(suffix))
    .map((address) => address.slice(0, -suffix.length).split("+")[0])
    .filter((local) => /^[a-z0-9-]{3,80}$/.test(local));
}

/** Checks the password the mail provider sends (HTTP basic, or an x-inbound-secret header). */
export function secretMatches(headers: { get(name: string): string | null }, secret: string): boolean {
  let given = headers.get("x-inbound-secret") ?? "";
  const basic = headers.get("authorization")?.match(/^Basic\s+(\S+)$/i);
  if (basic) given = Buffer.from(basic[1], "base64").toString("utf8").replace(/^[^:]*:/, "");
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return secret.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

export interface InboundCamp {
  id: string;
  /** False when the trial has ended: the email is kept, but no reply is written. */
  writeReplies: boolean;
}

export interface InboundStore {
  findCamp(address: string): Promise<InboundCamp | null>;
  saveConfirmLink(campId: string, url: string): Promise<void>;
  /** Saves the email and returns its id, or null when it was already saved. */
  saveEmail(camp: InboundCamp, email: InboundEmail): Promise<string | null>;
  writeReply(camp: InboundCamp, id: string, email: InboundEmail): Promise<void>;
}

/** Handles one delivery. The email is saved before the reply is written, so it can't be lost. */
export async function handleInbound(input: {
  headers: { get(name: string): string | null };
  secret: string;
  domain: string;
  read: () => Promise<unknown>;
  store: InboundStore;
}): Promise<{ status: number; message: string }> {
  if (!secretMatches(input.headers, input.secret)) return { status: 401, message: "Not allowed" };
  let payload: unknown;
  try {
    payload = await input.read();
  } catch {
    return { status: 400, message: "Not a readable email" };
  }
  const email = parseInbound(payload);
  if (!email) return { status: 400, message: "Not a readable email" };

  let camp: InboundCamp | null = null;
  for (const address of campAddresses(email, input.domain)) {
    camp = await input.store.findCamp(address);
    if (camp) break;
  }
  if (!camp) return { status: 404, message: "No camp has this address" };

  if (email.fromEmail === "forwarding-noreply@google.com") {
    const link = gmailConfirmLink(email);
    if (link) await input.store.saveConfirmLink(camp.id, link);
    return { status: 200, message: "Forwarding request noted" };
  }
  if (email.automatic || !email.body) return { status: 200, message: "Nothing to answer" };

  const id = await input.store.saveEmail(camp, email);
  if (!id) return { status: 200, message: "Already received" };
  if (camp.writeReplies) await input.store.writeReply(camp, id, email);
  return { status: 200, message: "Received" };
}
