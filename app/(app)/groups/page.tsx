import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { createRetreatGroup } from "./actions";
import { PageHeader } from "@/components/ui/PageHeader";
import { AddPanel } from "@/components/ui/AddPanel";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { GroupFields } from "@/components/groups/GroupFields";
import { GroupRow } from "@/components/groups/GroupRow";
import { todayISODate } from "@/lib/dates";

export const metadata: Metadata = { title: "Groups" };

export const dynamic = "force-dynamic";

export default async function RetreatGroupsPage() {
  const supabase = await createClient();
  const { data: groups } = await supabase
    .from("retreat_groups")
    .select("*")
    .order("arrival_date", { ascending: true, nullsFirst: false });

  const today = todayISODate();
  const all = groups ?? [];
  const lastDay = (g: (typeof all)[number]) => g.departure_date ?? g.arrival_date;
  const upcoming = all.filter((g) => g.status !== "cancelled" && (!lastDay(g) || lastDay(g)! >= today));
  const past = all.filter((g) => g.status !== "cancelled" && lastDay(g) && lastDay(g)! < today).reverse();
  const cancelled = all.filter((g) => g.status === "cancelled");

  const confirmed = upcoming.filter((g) => g.status === "confirmed");
  const guests = confirmed.reduce((sum, g) => sum + (g.headcount ?? 0), 0);
  const pendingCount = upcoming.filter((g) => g.status === "inquiry" || g.status === "tentative").length;

  return (
    <div>
      <PageHeader title="Groups" description="Everyone coming to stay, and everyone who's asked." />

      <AddPanel label="New group">
        <form action={createRetreatGroup} className="space-y-4">
          <GroupFields />
          <SubmitButton pendingText="Saving..." className="w-full sm:w-auto">
            Add group
          </SubmitButton>
        </form>
      </AddPanel>

      <dl className="mb-8 grid max-w-2xl grid-cols-3 gap-4">
        {[
          ["Confirmed groups", String(confirmed.length)],
          ["Guests coming", String(guests)],
          ["Not confirmed yet", String(pendingCount)],
        ].map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse justify-end">
            <dt className="font-medium text-muted">{label}</dt>
            <dd className="text-[40px] font-bold leading-tight tracking-[-0.03em]">{value}</dd>
          </div>
        ))}
      </dl>

      <section className="mb-8">
        <h2 className="mb-3 text-xl font-bold tracking-[-0.02em]">Upcoming</h2>
        <Card className="px-5 py-2 md:px-8 md:py-3">
          {upcoming.length > 0 ? (
            <div className="divide-y divide-border">
              {upcoming.map((g) => (
                <GroupRow key={g.id} group={g} />
              ))}
            </div>
          ) : (
            <div className="py-6">
              <EmptyState title="No upcoming groups" description="When a group emails, you can add them here as you reply." />
            </div>
          )}
        </Card>
      </section>

      {past.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-xl font-bold tracking-[-0.02em]">Past stays</h2>
          <Card className="px-5 py-2 md:px-8 md:py-3">
            <div className="divide-y divide-border">
              {past.map((g) => (
                <GroupRow key={g.id} group={g} />
              ))}
            </div>
          </Card>
        </section>
      )}

      {cancelled.length > 0 && (
        <section>
          <h2 className="mb-3 text-xl font-bold tracking-[-0.02em]">Cancelled</h2>
          <Card className="px-5 py-2 md:px-8 md:py-3">
            <div className="divide-y divide-border">
              {cancelled.map((g) => (
                <GroupRow key={g.id} group={g} />
              ))}
            </div>
          </Card>
        </section>
      )}
    </div>
  );
}
