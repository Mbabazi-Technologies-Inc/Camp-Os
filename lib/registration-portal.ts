// A camp's registration portal (most Ontario camps use CampBrain). Drafts send
// form, payment and account questions there instead of guessing an answer.
// Shared by the Settings action, the AI prompt and the offline draft writer.

export const MAX_PORTAL_URL_LENGTH = 500;

export type PortalUrlResult = { ok: true; url: string | null } | { ok: false; error: string };

/**
 * Check a director's input. Empty clears the setting. Only absolute http(s)
 * links with a host are accepted; a bare "camp.campbrainregistration.com" gets
 * "https://" added. Mirrors the check constraint in supabase/schema.sql.
 */
export function parsePortalUrl(raw: string): PortalUrlResult {
  const input = raw.trim();
  if (!input) return { ok: true, url: null };
  if (input.length > MAX_PORTAL_URL_LENGTH) {
    return { ok: false, error: "That link is too long." };
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(input) ? input : `https://${input}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { ok: false, error: "Enter a web address, like https://yourcamp.campbrainregistration.com." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "The registration portal link must start with https:// or http://." };
  }
  if (!parsed.hostname || !parsed.hostname.includes(".") || parsed.username || parsed.password) {
    return { ok: false, error: "Enter a web address, like https://yourcamp.campbrainregistration.com." };
  }
  const url = parsed.toString();
  // Normalising can lengthen the input (percent-encoded non-ASCII, an added
  // "https://" or trailing "/"), so check the stored form against the limit
  // the database enforces too.
  if (url.length > MAX_PORTAL_URL_LENGTH) {
    return { ok: false, error: "That link is too long." };
  }
  return { ok: true, url };
}

/** Words that mark a question as being about forms, payments or accounts. */
const PORTAL_TOPIC =
  /\b(forms?|register(ed|ing)?|registration|sign(ing)?[ -]?up|enrol(l)?(ment|ed|ing)?|accounts?|log ?in|password|portal|payments?|pay(ing)?|deposit|balance|invoice|receipt|refund|instal(l)?ments?|fees?|waiver|consent|medical form|health form)\b/i;

/** True when the email asks something the registration portal handles. */
export function isPortalTopic(text: string): boolean {
  return PORTAL_TOPIC.test(text);
}

/** The sentence a draft uses to point a parent to the portal. */
export function portalSentence(url: string): string {
  return `You can complete forms, make payments and update your account details any time in our registration portal: ${url}`;
}

/** The line added to the AI prompt when a portal is set. */
export function portalPromptLine(url: string): string {
  return `CAMP REGISTRATION PORTAL: ${url}\nFor questions about forms, payments, balances, receipts or account access, point the parent to this portal link in the draft instead of giving account-specific details. Use the link exactly as written.`;
}
