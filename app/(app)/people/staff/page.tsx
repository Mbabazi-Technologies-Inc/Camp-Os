import type { Metadata } from "next";
import { requireCamp } from "@/lib/auth";
import { createStaff } from "../actions";
import { PageHeader } from "@/components/ui/PageHeader";
import { AddPanel } from "@/components/ui/AddPanel";
import { PersonRow } from "@/components/people/PersonRow";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { StaffFields, staffTags } from "@/components/people/StaffFields";
import { teamsOf } from "@/lib/routines";
import { todayISODate } from "@/lib/dates";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { SearchBox } from "@/components/people/SearchBox";

export const metadata: Metadata = { title: "Staff" };

export const dynamic = "force-dynamic";

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const { supabase, role } = await requireCamp();

  let query = supabase.from("staff").select("*").order("last_name", { ascending: true });
  if (q?.trim()) {
    const term = q.trim().replaceAll("%", "").replaceAll(",", "");
    query = query.or(
      `first_name.ilike.%${term}%,last_name.ilike.%${term}%,role.ilike.%${term}%,team.ilike.%${term}%`
    );
  }
  const [{ data: staff }, { data: everyone }] = await Promise.all([
    query,
    supabase.from("staff").select("*"),
  ]);
  const teams = teamsOf(everyone ?? []);
  const today = todayISODate();

  return (
    <div>
      <PageHeader title="Staff" description="Your team, and who tasks go to." />

      {role === "director" && (
        <AddPanel label="Add staff member">
          <form action={createStaff} className="space-y-3">
            <StaffFields teams={teams} />
            <SubmitButton pendingText="Saving..." className="w-full sm:w-auto">
              Add staff member
            </SubmitButton>
          </form>
        </AddPanel>
      )}

      <SearchBox placeholder="Search staff by name, role or team..." defaultValue={q} />

      <Card className="px-5 py-2 md:px-8 md:py-3">
        {staff && staff.length > 0 ? (
          <div className="divide-y divide-border">
            {staff.map((member) => (
              <PersonRow
                key={member.id}
                href={`/people/staff/${member.id}`}
                name={`${member.first_name} ${member.last_name}`}
                detail={[member.role, member.phone, member.email].filter(Boolean).join(", ") || "No details yet"}
                tags={staffTags(member, today).map((tag) => tag.label)}
              />
            ))}
          </div>
        ) : (
          <div className="py-6">
            <EmptyState
              title={q ? "No staff match your search" : "No staff yet"}
              description={q ? "Try a different name or role." : role === "director" ? "Add your first staff member above." : "A director can add them."}
            />
          </div>
        )}
      </Card>
    </div>
  );
}
