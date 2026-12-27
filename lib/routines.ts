import { cache } from "react";
import type { Database } from "@/lib/supabase/database.types";
import { getCampBilling, requireCamp } from "@/lib/auth";
import { generateRoutineTasks } from "@/lib/routine-tasks";

export { checklistFrom, generateRoutineTasks, routineRunsOn, routineTargets, staffActiveOn, weekdayOf } from "@/lib/routine-tasks";

type Routine = Database["public"]["Tables"]["routines"]["Row"];
type Staff = Database["public"]["Tables"]["staff"]["Row"];

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const WEEKDAYS_PLURAL = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

/** Distinct team names, for "send to a team". */
export function teamsOf(staff: Staff[]): string[] {
  const seen = new Map<string, string>();
  for (const member of staff) {
    const team = member.team?.trim();
    if (team && !seen.has(team.toLowerCase())) seen.set(team.toLowerCase(), team);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/** "08:30" -> "8:30 am" */
export function formatTime(time: string | null): string | null {
  if (!time) return null;
  const [h, m] = time.split(":").map(Number);
  if (Number.isNaN(h)) return time;
  const suffix = h >= 12 ? "pm" : "am";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m || 0).padStart(2, "0")} ${suffix}`;
}

export function describeDays(routine: Pick<Routine, "frequency" | "weekdays">): string {
  if (routine.frequency === "daily") return "Every day";
  const days = [...(routine.weekdays ?? [])].sort();
  const key = days.join(",");
  if (key === "1,2,3,4,5") return "Weekdays";
  if (key === "0,6") return "Weekends";
  if (days.length === 7) return "Every day";
  if (days.length === 1) return WEEKDAYS_PLURAL[days[0]];
  return days.map((d) => WEEKDAYS[d]).join(", ");
}

export function describeSchedule(routine: Routine): string {
  const time = formatTime(routine.due_time);
  return time ? `${describeDays(routine)} · ${time}` : describeDays(routine);
}

export function describeTarget(routine: Pick<Routine, "target_type" | "target_staff_id" | "target_team">, staff: Staff[]): string {
  if (routine.target_type === "team") return `${routine.target_team} team`;
  const member = staff.find((m) => m.id === routine.target_staff_id);
  return member ? `${member.first_name} ${member.last_name}` : "Someone who has left";
}

/** "Now" as HH:MM in the camp's time zone, for spotting tasks that are late today. */
export function campTimeNow(): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Toronto",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
}

/** Once per request: make sure today's routine tasks exist before anything lists tasks. */
export const ensureRoutineTasks = cache(async (isoDate: string) => {
  const { supabase, campId } = await requireCamp();
  // A read-only camp (trial over, not subscribed) gets no new rows, routine
  // tasks included.
  if ((await getCampBilling(supabase, campId))?.readOnly) return;
  await generateRoutineTasks(supabase, campId, isoDate);
});

/** The staff record linked to a login, if any. */
export const getMyStaff = cache(async (): Promise<Staff | null> => {
  const { supabase, userId } = await requireCamp();
  const { data } = await supabase.from("staff").select("*").eq("profile_id", userId).maybeSingle();
  return data ?? null;
});

/**
 * PostgREST `.or()` filter for "my tasks": what's assigned to me, plus, for
 * the director, the shared office tasks that belong to nobody in particular.
 */
export function myTasksFilter(isDirector: boolean, me: Staff | null): string {
  if (isDirector) return me ? `assigned_to.is.null,assigned_to.eq.${me.id}` : "assigned_to.is.null";
  return `assigned_to.eq.${me?.id ?? "00000000-0000-0000-0000-000000000000"}`;
}
