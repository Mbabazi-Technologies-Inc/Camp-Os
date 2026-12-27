import type { Database } from "@/lib/supabase/database.types";
import type { CampContext } from "@/lib/auth";

// Who a routine reaches on a day, and making their tasks. Used by pages and by
// the daily job. No Next imports, so it can be unit-tested.

type Routine = Database["public"]["Tables"]["routines"]["Row"];
type Staff = Database["public"]["Tables"]["staff"]["Row"];
type Supabase = Pick<CampContext["supabase"], "from">;

export function weekdayOf(isoDate: string): number {
  return new Date(isoDate + "T00:00:00").getDay();
}

/** Whether a routine produces tasks on the given day. */
export function routineRunsOn(routine: Routine, isoDate: string): boolean {
  if (!routine.active) return false;
  if (isoDate < routine.starts_on) return false;
  if (routine.ends_on && isoDate > routine.ends_on) return false;
  if (routine.frequency === "weekly") return (routine.weekdays ?? []).includes(weekdayOf(isoDate));
  return true;
}

/** Summer staff stop receiving tasks once their access has ended. */
export function staffActiveOn(member: Staff, isoDate: string): boolean {
  return !member.access_ends || isoDate <= member.access_ends;
}

const sameTeam = (a: string | null, b: string | null) =>
  (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase() && Boolean(a?.trim());

/** Everyone a routine (or a one-off send) reaches on a given day. */
export function routineTargets(
  routine: Pick<Routine, "target_type" | "target_staff_id" | "target_team">,
  staff: Staff[],
  isoDate: string
): Staff[] {
  const active = staff.filter((member) => staffActiveOn(member, isoDate));
  if (routine.target_type === "person") return active.filter((m) => m.id === routine.target_staff_id);
  return active.filter((m) => sameTeam(m.team, routine.target_team));
}

/**
 * Creates each person's copy of every routine due on `isoDate` that doesn't
 * exist yet. The camp is always named, because the daily job runs with access to
 * every camp. Safe to call repeatedly: existing copies are skipped, and the
 * database's unique index catches any race between two requests.
 */
export async function generateRoutineTasks(
  supabase: Supabase,
  campId: string,
  isoDate: string
): Promise<number> {
  const { data: routines } = await supabase.from("routines").select("*").eq("camp_id", campId).eq("active", true);
  const due = (routines ?? []).filter((r) => routineRunsOn(r, isoDate));
  if (due.length === 0) return 0;

  const [{ data: staff }, { data: existing }] = await Promise.all([
    supabase.from("staff").select("*").eq("camp_id", campId),
    supabase
      .from("tasks")
      .select("routine_id, assigned_to")
      .eq("camp_id", campId)
      .eq("due_date", isoDate)
      .in(
        "routine_id",
        due.map((r) => r.id)
      ),
  ]);

  const have = new Set((existing ?? []).map((t) => `${t.routine_id}:${t.assigned_to}`));
  let created = 0;
  for (const routine of due) {
    for (const member of routineTargets(routine, staff ?? [], isoDate)) {
      if (have.has(`${routine.id}:${member.id}`)) continue;
      const { error } = await supabase.from("tasks").insert({
        camp_id: campId,
        created_by: routine.created_by,
        title: routine.title,
        description: routine.description,
        due_date: isoDate,
        due_time: routine.due_time,
        priority: routine.priority,
        assigned_to: member.id,
        routine_id: routine.id,
        checklist: checklistFrom(routine.checklist),
      });
      if (!error) created += 1;
      have.add(`${routine.id}:${member.id}`);
    }
  }
  return created;
}

/** A fresh, unticked copy of a list of steps (or null when there are none). */
export function checklistFrom(labels: string[] | null | undefined) {
  const items = (labels ?? []).map((label) => label.trim()).filter(Boolean);
  return items.length ? items.map((label) => ({ label, done: false })) : null;
}
