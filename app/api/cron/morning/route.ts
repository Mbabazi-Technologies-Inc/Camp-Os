import { NextResponse, type NextRequest } from "next/server";
import { refuseCron } from "@/lib/cron";
import { sendMorningNotices } from "@/lib/daily";
import { isPushConfigured } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// At 7 am in Ontario (8 am in summer time): tell people how many tasks they have.
export async function GET(request: NextRequest) {
  const refused = refuseCron(request);
  if (refused) return refused;
  if (!isPushConfigured()) return NextResponse.json({ told: 0 });
  try {
    const { done, failed } = await sendMorningNotices(createAdminClient());
    if (failed) console.error(`Morning notices failed for ${failed} camp(s)`);
    return NextResponse.json({ told: done }, { status: failed ? 500 : 200 });
  } catch {
    console.error("Morning notices failed");
    return NextResponse.json({ error: "Couldn't send them" }, { status: 500 });
  }
}
