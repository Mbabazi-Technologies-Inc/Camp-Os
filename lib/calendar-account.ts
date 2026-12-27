import type { createClient } from "@/lib/supabase/server";
import { freshAccessToken } from "@/lib/google-tokens";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export interface CalendarConnection {
  email: string;
  calendarId: string;
  accessToken: string;
  lastSyncedAt: string | null;
}

// The camp's connected Calendar, with a key that works right now. Null when nothing
// is connected. The signed-in person must belong to the camp: their own access
// decides whether the connection is found at all.
export async function getCalendarConnection(
  supabase: Supabase,
  campId: string
): Promise<CalendarConnection | null> {
  const { data: account } = await supabase
    .from("calendar_accounts")
    .select("*")
    .eq("camp_id", campId)
    .maybeSingle();
  if (!account) return null;

  const accessToken = await freshAccessToken(campId, "calendar");
  if (!accessToken) return null;
  return {
    email: account.email,
    calendarId: account.calendar_id,
    accessToken,
    lastSyncedAt: account.last_synced_at,
  };
}
