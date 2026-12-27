import { NextResponse } from "next/server";
import { isPushConfigured } from "@/lib/env";
import { isPushEndpoint } from "@/lib/push-rules";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const key = (value: unknown) => (typeof value === "string" && /^[A-Za-z0-9_=-]{16,200}$/.test(value) ? value : null);

/** Remembers the device someone turned notifications on from. */
export async function POST(request: Request) {
  if (!isPushConfigured()) return NextResponse.json({ error: "Not set up" }, { status: 503 });
  // A form on another website can't send JSON here.
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Not allowed" }, { status: 415 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });

  const sent = (await request.json().catch(() => null)) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const p256dh = key(sent?.keys?.p256dh);
  const auth = key(sent?.keys?.auth);
  if (!isPushEndpoint(sent?.endpoint) || !p256dh || !auth) return NextResponse.json({ error: "Not a device" }, { status: 400 });

  const { data, error } = await supabase.rpc("save_push_subscription", { p_endpoint: sent.endpoint, p_p256dh: p256dh, p_auth: auth });
  if (error || !data) return NextResponse.json({ error: "Couldn't save that" }, { status: 500 });
  return NextResponse.json({ saved: true });
}
