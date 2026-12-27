import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireCamp } from "@/lib/auth";
import { CAMP_TIME_ZONE, todayISODate } from "@/lib/dates";
import { EMAIL_CATEGORY_LABELS } from "@/lib/labels";
import { approvals, parsePeriod, summarize } from "@/lib/records";
import { loadRecords } from "@/lib/records-data";
import { formatMinutes } from "@/lib/setup-checklist";
import { PrintButton } from "@/components/PrintButton";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Label } from "@/components/ui/Field";
import { DatePicker } from "@/components/ui/DatePicker";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "For your board" };

export const dynamic = "force-dynamic";

const day = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric" });
const moment = (iso: string) =>
  new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: CAMP_TIME_ZONE });

const SHOWN = 50;

export default async function RecordsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const params = await searchParams;
  const { supabase, campId, role } = await requireCamp();
  if (role !== "director") redirect("/dashboard");

  const period = parsePeriod(params, todayISODate());
  const [{ data: camp }, arrived, approvedRows] = await Promise.all([
    supabase.from("camps").select("name").eq("id", campId).maybeSingle(),
    loadRecords(supabase, campId, period, "created_at"),
    loadRecords(supabase, campId, period, "approved_at"),
  ]);
  const stats = summarize(arrived);
  const log = approvals(approvedRows);
  const most = stats.topCategories[0]?.count ?? 1;
  const figures: [string, string | number][] = [
    ["Emails sorted", stats.sorted],
    ["Replies written for you", stats.written],
    ["Approved as written", stats.approvedUnchanged],
    ["Approved after changes", stats.approvedEdited],
    ["Private, held for you", stats.heldForYou],
    ["Usual time to approve", stats.medianMinutes === null ? "None yet" : formatMinutes(stats.medianMinutes)],
  ];

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="For your board"
        description={`${camp?.name ?? "Your camp"}, ${day(period.from)} to ${day(period.to)}`}
        action={<span className="print:hidden"><PrintButton /></span>}
      />

      <form className="mb-6 flex flex-wrap items-end gap-3 print:hidden">
        <div>
          <Label htmlFor="from">From</Label>
          <DatePicker id="from" name="from" label="From" value={period.from} max={todayISODate()} required />
        </div>
        <div>
          <Label htmlFor="to">To</Label>
          <DatePicker id="to" name="to" label="To" value={period.to} max={todayISODate()} required />
        </div>
        <Button type="submit" variant="secondary">Show</Button>
      </form>

      {stats.sorted === 0 && log.length === 0 ? (
        <section className="rounded-3xl bg-surface"><EmptyState title="Nothing in these dates" description="Choose a longer period, or check back once some emails have come in." /></section>
      ) : (
        <>
          <section className="rounded-3xl bg-surface p-5 md:p-8 print:p-0">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-7 md:grid-cols-3">
              {figures.map(([label, value]) => (
                <div key={label} className="flex flex-col-reverse justify-end">
                  <dt className="text-muted">{label}</dt>
                  <dd className={`font-bold leading-tight tracking-[-0.03em] ${typeof value === "number" ? "text-[40px]" : "text-2xl"}`}>{value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-6 text-muted">
              Time runs from when an email reached the app, or was pasted, to when its reply was approved. No reply is ever sent
              automatically.
            </p>
          </section>

          {stats.topCategories.length > 0 && (
            <section className="mt-4 rounded-3xl bg-surface p-5 md:p-8 print:mt-8 print:p-0">
              <h2 className="text-xl font-bold tracking-[-0.02em]">What people wrote about</h2>
              <ul className="mt-4 space-y-3">
                {stats.topCategories.map(({ label, count }) => (
                  <li key={label} className="grid grid-cols-[7.5rem_1fr_2.5rem] items-center gap-3">
                    <span className="font-semibold">{label}</span>
                    <span aria-hidden className="h-3 rounded-full bg-background">
                      <span className="block h-3 rounded-full bg-primary" style={{ width: `${(count / most) * 100}%`, printColorAdjust: "exact" }} />
                    </span>
                    <span className="text-right font-semibold">{count}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="mt-4 rounded-3xl bg-surface p-5 md:p-8 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-bold tracking-[-0.02em]">Who approved each reply</h2>
              {log.length > 0 && (
                <a
                  href={`/records/export?from=${period.from}&to=${period.to}`}
                  className="inline-flex h-11 items-center rounded-full border border-primary/30 px-5 font-semibold hover:bg-surface-muted"
                >
                  Download spreadsheet
                </a>
              )}
            </div>
            {log.length === 0 ? (
              <p className="mt-3 text-muted">No replies were approved in these dates.</p>
            ) : (
              <ul className="mt-3 divide-y divide-border">
                {log.slice(0, SHOWN).map((r) => (
                  <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-5 py-3">
                    <span>
                      <span className="font-semibold">{r.approved_by_name ?? "Name not recorded"}</span>
                      <span className="block text-muted">
                        {r.sensitive_kinds?.length ? "Private email" : EMAIL_CATEGORY_LABELS[r.category ?? "other"]}
                        {r.edited_before_approval ? ", changed first" : ", as written"}
                      </span>
                    </span>
                    <span className="text-muted">{moment(r.approved_at!)}</span>
                  </li>
                ))}
              </ul>
            )}
            {log.length > SHOWN && <p className="mt-3 text-muted">Showing the latest {SHOWN} of {log.length}. The spreadsheet has them all.</p>}
          </section>
        </>
      )}
    </div>
  );
}
