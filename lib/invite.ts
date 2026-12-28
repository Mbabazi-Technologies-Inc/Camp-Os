const TOKEN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The secret from an invite link, or null when it can't be one. */
export function parseInviteToken(raw: string | null | undefined): string | null {
  const token = raw?.trim() ?? "";
  return TOKEN.test(token) ? token.toLowerCase() : null;
}

/** The page an invited person opens. A director copies it from Settings. */
export function invitePath(token: string): string {
  return `/invite/${token}`;
}
