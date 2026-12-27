// What a director shows the board: how much was handled, how fast, and who
// approved each reply. Counts and categories only, never a family's words or
// names. Pure functions, so the arithmetic can be tested.

import { EMAIL_CATEGORY_LABELS } from "@/lib/labels";
import type { Database } from "@/lib/supabase/database.types";

type Draft = Database["public"]["Tables"]["email_drafts"]["Row"];

/** Only what the page needs: the text of an email is never loaded for it. */
export const RECORD_COLUMNS =
  "id, category, source, status, created_at, sensitive_kinds, draft_problem, approved_at, approved_by_name, edited_before_approval";

export type RecordRow = Pick<
  Draft,
  | "id"
  | "category"
  | "source"
  | "status"
  | "created_at"
  | "sensitive_kinds"
  | "draft_problem"
  | "approved_at"
  | "approved_by_name"
  | "edited_before_approval"
>;

export interface RecordSummary {
  sorted: number;
  /** Replies the app wrote, not counting private emails or ones it couldn't write. */
  written: number;
  approvedUnchanged: number;
  approvedEdited: number;
  heldForYou: number;
  /** Middle time from an email reaching the app to its reply being approved. */
  medianMinutes: number | null;
  topCategories: { label: string; count: number }[];
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function summarize(rows: RecordRow[]): RecordSummary {
  const held = rows.filter((r) => r.sensitive_kinds?.length);
  const ordinary = rows.filter((r) => !r.sensitive_kinds?.length);
  const written = ordinary.filter((r) => !r.draft_problem);
  const approved = written.filter((r) => r.status === "approved");
  const waits = rows
    .filter((r) => r.status === "approved" && r.approved_at)
    .map((r) => (Date.parse(r.approved_at!) - Date.parse(r.created_at)) / 60_000)
    .filter((minutes) => minutes >= 0);

  const counts = new Map<string, number>();
  for (const row of rows) {
    const label = EMAIL_CATEGORY_LABELS[row.category ?? "other"];
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const middle = median(waits);
  return {
    sorted: rows.length,
    written: written.length,
    approvedUnchanged: approved.filter((r) => r.edited_before_approval === false).length,
    approvedEdited: approved.filter((r) => r.edited_before_approval === true).length,
    heldForYou: held.length,
    medianMinutes: middle === null ? null : Math.round(middle),
    topCategories: [...counts]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, 5),
  };
}

/** Approved replies, newest first. */
export function approvals(rows: RecordRow[]): RecordRow[] {
  return rows
    .filter((r) => r.status === "approved" && r.approved_at)
    .sort((a, b) => b.approved_at!.localeCompare(a.approved_at!));
}

const SOURCE_LABELS = { manual: "Pasted", gmail: "Gmail", forward: "Forwarded" } as const;

/** One spreadsheet cell. A leading = + - @ would run as a formula, so it's quoted. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** The approval record as a spreadsheet file. No email text, names or addresses of families. */
export function approvalsCsv(rows: RecordRow[]): string {
  const header = ["Approved at", "Approved by", "About", "Email arrived", "Came from", "Changed before approving", "Private details", "Reference"];
  const lines = approvals(rows).map((r) =>
    [
      r.approved_at!,
      r.approved_by_name ?? "Not recorded",
      EMAIL_CATEGORY_LABELS[r.category ?? "other"],
      r.created_at,
      SOURCE_LABELS[r.source],
      r.edited_before_approval ? "Yes" : "No",
      r.sensitive_kinds?.length ? "Yes" : "No",
      r.id,
    ]
      .map(cell)
      .join(",")
  );
  return [header.join(","), ...lines].join("\r\n") + "\r\n";
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (value: string | undefined): value is string =>
  Boolean(value && ISO_DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));

/** The period asked for, or the last 30 days. Both days are included. */
export function parsePeriod(params: { from?: string; to?: string }, today: string): { from: string; to: string } {
  const to = isDay(params.to) ? params.to : today;
  const start = new Date(`${to}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 29);
  const from = isDay(params.from) ? params.from : start.toISOString().slice(0, 10);
  return from <= to ? { from, to } : { from: to, to: from };
}

/** The instant a day starts in the camp's time zone, as the database stores times. */
export function dayStart(day: string, timeZone: string, addDays = 0): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + addDays);
  // How far the zone is from UTC at that moment, then once more in case the
  // clocks changed in between.
  const offset = (at: Date) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
      })
        .formatToParts(at)
        .map((p) => [p.type, p.value])
    );
    return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - at.getTime();
  };
  const first = new Date(date.getTime() - offset(date));
  return new Date(date.getTime() - offset(first)).toISOString();
}
