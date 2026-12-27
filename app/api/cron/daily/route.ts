import { NextResponse, type NextRequest } from "next/server";
import { refuseCron } from "@/lib/cron";
import { createRoutineTasksEverywhere } from "@/lib/daily";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Early each morning (see vercel.json): create the day's routine tasks, and
// remove the text of private emails that a camp has asked us not to keep.
// Neither waits on the other.
export async function GET(request: NextRequest) {
  const refused = refuseCron(request);
  if (refused) return refused;
  const admin = createAdminClient();
  const [cleanUp, routines] = await Promise.allSettled([
    (async () => {
      const { data, error } = await admin.rpc("remove_old_sensitive_text", { p_camp: null });
      if (error) throw new Error(error.code);
      return data;
    })(),
    createRoutineTasksEverywhere(admin),
  ]);
  const problems: string[] = [];
  if (cleanUp.status === "rejected") problems.push("clean-up");
  if (routines.status === "rejected" || routines.value.failed > 0) problems.push("routine tasks");
  if (problems.length) console.error("Daily job had problems with:", problems.join(", "));
  return NextResponse.json(
    {
      removed: cleanUp.status === "fulfilled" ? cleanUp.value : null,
      tasks: routines.status === "fulfilled" ? routines.value.done : null,
      problems,
    },
    { status: problems.length ? 500 : 200 }
  );
}
