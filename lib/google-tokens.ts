import "server-only";
import { refreshAccessToken } from "@/lib/google";
import { createServerStore } from "@/lib/supabase/admin";
import type { GoogleService } from "@/lib/supabase/database.types";

// A camp's Google keys. They live in a table no signed-in user can read, so
// everything here goes through the server's own database access.

interface GoogleTokens {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
}

const expiry = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

/** A key that works right now, renewed with Google if it has run out. Null when not connected. */
export async function freshAccessToken(campId: string, service: GoogleService): Promise<string | null> {
  const store = createServerStore();
  const { data: token } = await store
    .from("google_tokens")
    .select("*")
    .eq("camp_id", campId)
    .eq("service", service)
    .maybeSingle();
  if (!token) return null;
  if (new Date(token.expires_at).getTime() - Date.now() >= 60_000) return token.access_token;

  const renewed = await refreshAccessToken(token.refresh_token);
  await store
    .from("google_tokens")
    .update({
      access_token: renewed.access_token,
      // Google occasionally changes the refresh token too.
      ...(renewed.refresh_token ? { refresh_token: renewed.refresh_token } : {}),
      expires_at: expiry(renewed.expires_in),
      updated_at: new Date().toISOString(),
    })
    .eq("camp_id", campId)
    .eq("service", service);
  return renewed.access_token;
}

/**
 * Saves a new connection in place of any earlier one. Call only after checking
 * the person is a director.
 */
export async function saveConnection(
  service: GoogleService,
  campId: string,
  userId: string,
  email: string,
  tokens: GoogleTokens & { refresh_token: string }
): Promise<void> {
  const store = createServerStore();
  const table = service === "gmail" ? "gmail_accounts" : "calendar_accounts";
  // Removing the old connection also removes its keys, so do it first.
  const removed = await store.from(table).delete().eq("camp_id", campId);
  if (removed.error) throw new Error("Couldn't replace the earlier connection");
  const account = await store.from(table).insert({ camp_id: campId, email, connected_by: userId });
  if (account.error) throw new Error("Couldn't save the connection");
  const saved = await store.from("google_tokens").insert({
    camp_id: campId,
    service,
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: expiry(tokens.expires_in),
  });
  if (saved.error) {
    await store.from(table).delete().eq("camp_id", campId);
    throw new Error("Couldn't save the connection's keys");
  }
}

/** Notes when a camp's Gmail or Calendar was last checked. */
export async function markSynced(service: GoogleService, campId: string): Promise<void> {
  await createServerStore()
    .from(service === "gmail" ? "gmail_accounts" : "calendar_accounts")
    .update({ last_synced_at: new Date().toISOString() })
    .eq("camp_id", campId);
}

/** Asks Google to cancel every key a camp gave us. Best effort: used when a camp leaves. */
export async function revokeGoogleAccess(campId: string): Promise<void> {
  const { data } = await createServerStore().from("google_tokens").select("*").eq("camp_id", campId);
  await Promise.all(
    (data ?? []).map((token) =>
      fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: token.refresh_token }),
        signal: AbortSignal.timeout(5_000),
      }).catch(() => undefined)
    )
  );
}
