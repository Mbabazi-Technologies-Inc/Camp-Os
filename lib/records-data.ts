import "server-only";
import type { CampContext } from "@/lib/auth";
import { CAMP_TIME_ZONE } from "@/lib/dates";
import { RECORD_COLUMNS, dayStart, type RecordRow } from "@/lib/records";

const PAGE = 1000;

/** Every email that arrived, or was approved, in the period. */
export async function loadRecords(
  supabase: CampContext["supabase"],
  campId: string,
  period: { from: string; to: string },
  by: "created_at" | "approved_at"
): Promise<RecordRow[]> {
  const rows: RecordRow[] = [];
  // The database returns at most 1,000 rows at a time, so walk forward by time.
  // Rows sharing the last moment are asked for again and skipped.
  const seen = new Set<string>();
  let from = dayStart(period.from, CAMP_TIME_ZONE);
  const until = dayStart(period.to, CAMP_TIME_ZONE, 1);
  for (;;) {
    const { data, error } = await supabase
      .from("email_drafts")
      .select(RECORD_COLUMNS)
      .eq("camp_id", campId)
      .gte(by, from)
      .lt(by, until)
      .order(by, { ascending: true })
      .limit(PAGE);
    if (error) throw new Error("Couldn't load the records");
    const page = (data ?? []) as unknown as RecordRow[];
    const fresh = page.filter((r) => !seen.has(r.id));
    fresh.forEach((r) => seen.add(r.id));
    rows.push(...fresh);
    if (page.length < PAGE || fresh.length === 0) return rows;
    from = page[page.length - 1][by]!;
  }
}
