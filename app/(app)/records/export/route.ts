import { type NextRequest } from "next/server";
import { requireCamp } from "@/lib/auth";
import { todayISODate } from "@/lib/dates";
import { approvalsCsv, parsePeriod } from "@/lib/records";
import { loadRecords } from "@/lib/records-data";

export const dynamic = "force-dynamic";

/** The approval record for a period, as a spreadsheet file. Directors only. */
export async function GET(request: NextRequest) {
  const { supabase, campId, role } = await requireCamp();
  if (role !== "director") return new Response("Only directors can download this.", { status: 403 });
  const search = request.nextUrl.searchParams;
  const period = parsePeriod({ from: search.get("from") ?? undefined, to: search.get("to") ?? undefined }, todayISODate());
  const rows = await loadRecords(supabase, campId, period, "approved_at");
  // The mark at the start tells Excel the file is UTF-8, so accents survive.
  return new Response("\uFEFF" + approvalsCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="approved-replies-${period.from}-to-${period.to}.csv"`,
      "cache-control": "no-store",
    },
  });
}
