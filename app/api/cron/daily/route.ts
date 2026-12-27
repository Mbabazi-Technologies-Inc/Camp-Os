import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { secretMatches } from "@/lib/inbound";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

// Once a day (see vercel.json): remove the text of private emails that a camp
// has asked us not to keep. Vercel sends CRON_SECRET as a bearer token.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret || !isSupabaseConfigured()) return NextResponse.json({ error: "Not set up" }, { status: 503 });
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!secretMatches(new Headers({ "x-inbound-secret": given }), secret)) {
    return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  }
  const { data, error } = await createAdminClient().rpc("remove_old_sensitive_text", { p_camp: null });
  if (error) {
    console.error("Daily clean-up failed:", error.code);
    return NextResponse.json({ error: "Clean-up failed" }, { status: 500 });
  }
  return NextResponse.json({ removed: data });
}
