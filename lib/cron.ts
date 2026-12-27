import { NextResponse, type NextRequest } from "next/server";
import { isServerStoreConfigured } from "@/lib/env";
import { secretMatches } from "@/lib/inbound";

/** Vercel sends CRON_SECRET as a bearer token. Returns the refusal, or null when the caller is allowed. */
export function refuseCron(request: NextRequest): NextResponse | null {
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret || !isServerStoreConfigured()) return NextResponse.json({ error: "Not set up" }, { status: 503 });
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!secretMatches(new Headers({ "x-inbound-secret": given }), secret)) {
    return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  }
  return null;
}
