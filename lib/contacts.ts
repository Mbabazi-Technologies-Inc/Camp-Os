// Who handles health, meals and payments at a camp. Directors set these in
// Settings; the holding reply to a private email points the family to them.

export interface CampContacts {
  health_contact?: string | null;
  dietary_contact?: string | null;
  billing_contact?: string | null;
}

const EMAIL = /^[^\s@<>"',;:]+@[^\s@<>"',;:]+\.[^\s@<>"',;:]{2,}$/;

/** Accepts an email address, or a web link (http or https). Blank clears it. */
export function parseContact(raw: string): { ok: true; value: string | null } | { ok: false } {
  const text = raw.trim();
  if (!text) return { ok: true, value: null };
  if (text.length > 500) return { ok: false };
  if (EMAIL.test(text)) return { ok: true, value: text };
  if (/\s/.test(text) || text.includes("@")) return { ok: false };
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) return { ok: false };
    return { ok: true, value: url.toString() };
  } catch {
    return { ok: false };
  }
}

const DIETARY = /\b(allerg\w*|celiac|coeliac|gluten|dairy|lactose|vegan|vegetarian|halal|kosher|diet\w*|nuts?|peanuts?|foods?|meals?)\b/i;

/**
 * The lines that point a family to the right person. Which ones appear depends
 * only on the kind of email; nothing the family wrote is repeated.
 */
export function contactLines(kinds: string[], text: string, contacts: CampContacts): string[] {
  const lines: string[] = [];
  if (kinds.includes("medical")) {
    if (contacts.dietary_contact && DIETARY.test(text)) lines.push(`Meals and allergies: ${contacts.dietary_contact}`);
    if (contacts.health_contact) lines.push(`Health and medication: ${contacts.health_contact}`);
  }
  if ((kinds.includes("payment") || kinds.includes("hardship")) && contacts.billing_contact) lines.push(`Payments: ${contacts.billing_contact}`);
  return lines;
}
