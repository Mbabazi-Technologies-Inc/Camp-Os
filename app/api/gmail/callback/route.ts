import { NextResponse, type NextRequest } from "next/server";
import { requireWritableCamp } from "@/lib/auth";
import { exchangeCodeForTokens, getGmailAddress } from "@/lib/gmail";
import { saveConnection } from "@/lib/google-tokens";
import { brand } from "@/lib/brand";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const storedState = request.cookies.get("gmail_oauth_state")?.value;

  const fail = (message: string) =>
    NextResponse.redirect(
      new URL("/settings?error=" + encodeURIComponent(message), request.url)
    );

  if (!code || !state || !storedState || state !== storedState) {
    return fail("Gmail connection was cancelled or the request expired. Please try again.");
  }

  // Outside the try: its redirects (signed out, read-only camp) must not be
  // swallowed by the catch below.
  const { campId, userId, role } = await requireWritableCamp();
  if (role !== "director") return fail("Only directors can connect Gmail.");

  try {

    const redirectUri = new URL("/api/gmail/callback", request.url).toString();
    const tokens = await exchangeCodeForTokens(code, redirectUri);

    if (!tokens.refresh_token) {
      return fail(
        `Google didn't grant offline access. Remove ${brand.name} from your Google account permissions and try connecting again.`
      );
    }

    const email = await getGmailAddress(tokens.access_token);
    await saveConnection("gmail", campId, userId, email, { ...tokens, refresh_token: tokens.refresh_token });

    const response = NextResponse.redirect(
      new URL(
        "/settings?notice=" + encodeURIComponent(`Gmail connected: ${email}`),
        request.url
      )
    );
    response.cookies.delete("gmail_oauth_state");
    return response;
  } catch {
    return fail("Couldn't complete the Gmail connection. Please try again.");
  }
}
