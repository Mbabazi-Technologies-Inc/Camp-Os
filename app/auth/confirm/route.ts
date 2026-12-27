import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { isSupabaseConfigured } from "@/lib/env";
import { safePath } from "@/lib/safe-path";
import { createClient } from "@/lib/supabase/server";

/** Where the links in account emails (confirm your address, reset your password) come back to. */
export async function GET(request: NextRequest) {
  const search = request.nextUrl.searchParams;
  const next = safePath(search.get("next"));
  const code = search.get("code");
  const tokenHash = search.get("token_hash");
  const type = search.get("type") as EmailOtpType | null;

  if (isSupabaseConfigured() && (code || (tokenHash && type))) {
    const supabase = await createClient();
    const { error } = code
      ? await supabase.auth.exchangeCodeForSession(code)
      : await supabase.auth.verifyOtp({ type: type!, token_hash: tokenHash! });
    if (!error) return NextResponse.redirect(new URL(next, request.url));
  }
  return NextResponse.redirect(
    new URL(
      "/login?error=" + encodeURIComponent("That link has expired or was already used. Sign in, or ask for a new one."),
      request.url
    )
  );
}
