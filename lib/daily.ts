import "server-only";
import { billingState } from "@/lib/billing";
import { todayISODate } from "@/lib/dates";
import { isStripeConfigured } from "@/lib/env";
import { sendNotice } from "@/lib/push";
import { morningNotice } from "@/lib/push-rules";
import { generateRoutineTasks, staffActiveOn } from "@/lib/routine-tasks";
import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;
const PAGE = 500;

/** Runs `work` for every camp that may still change things. One camp's failure doesn't stop the rest. */
async function eachCamp(admin: Admin, work: (campId: string) => Promise<number>) {
  let done = 0;
  let failed = 0;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from("camps")
      .select("id, subscription_status, trial_ends_at, stripe_customer_id, stripe_subscription_id")
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error("Couldn't list the camps");
    for (const camp of data) {
      if (isStripeConfigured() && billingState(camp).readOnly) continue;
      try {
        done += await work(camp.id);
      } catch {
        failed += 1;
      }
    }
    if (data.length < PAGE) return { done, failed };
  }
}

/** Creates today's routine tasks for every camp. Safe to run twice. */
export function createRoutineTasksEverywhere(admin: Admin) {
  const today = todayISODate();
  return eachCamp(admin, (campId) => generateRoutineTasks(admin, campId, today));
}

/** Tells each person how many tasks they have today, late ones included. */
export function sendMorningNotices(admin: Admin) {
  const today = todayISODate();
  return eachCamp(admin, async (campId) => {
    const [{ data: staff, error }, { data: tasks, error: taskError }] = await Promise.all([
      admin.from("staff").select("*").eq("camp_id", campId).not("profile_id", "is", null),
      admin
        .from("tasks")
        .select("assigned_to")
        .eq("camp_id", campId)
        .eq("status", "open")
        .not("assigned_to", "is", null)
        .lte("due_date", today)
        .order("due_date", { ascending: false }),
    ]);
    if (error || taskError) throw new Error("Couldn't load tasks");
    let told = 0;
    for (const member of staff) {
      const count = tasks.filter((t) => t.assigned_to === member.id).length;
      if (!count || !member.profile_id || !staffActiveOn(member, today)) continue;
      await sendNotice(campId, { people: [member.profile_id] }, morningNotice(count));
      told += 1;
    }
    return told;
  });
}
