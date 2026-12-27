import { cookies } from "next/headers";
import { isOpenAIConfigured, isSupabaseConfigured } from "@/lib/env";
import { FlaskConical } from "lucide-react";
import { DEMO_CAMP_NAME } from "@/lib/demo/seed";
import { createClient } from "@/lib/supabase/server";
import { DEMO_USER_ID } from "@/lib/demo/seed";
import { DEMO_VIEW_AS_COOKIE } from "@/lib/demo/client";
import { staffActiveOn } from "@/lib/routines";
import { todayISODate } from "@/lib/dates";
import { restartDemo } from "@/app/login/actions";
import { DemoViewAs } from "@/components/DemoViewAs";

// Shown whenever the app is running on sample data, so nothing here is
// mistaken for the camp's real records.
export async function DemoBanner() {
  if (isSupabaseConfigured()) return null;

  // Staff the director can "view as": everyone still on staff except themselves.
  const supabase = await createClient();
  const { data: staff } = await supabase.from("staff").select("*").order("first_name", { ascending: true });
  const today = todayISODate();
  const people = (staff ?? [])
    .filter((m) => m.profile_id !== DEMO_USER_ID && staffActiveOn(m, today))
    .map((m) => ({ id: m.id, name: `${m.first_name} ${m.last_name}`, detail: m.role ?? m.team ?? "Staff" }));
  const current = (await cookies()).get(DEMO_VIEW_AS_COOKIE)?.value ?? "";

  const aiNote = isOpenAIConfigured()
    ? ""
    : " Replies come from simple rules, not the full AI.";

  return (
    <div data-app-chrome className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 bg-accent-soft px-4 py-1.5 text-center">
      <p className="text-[13px] text-foreground">
        <FlaskConical size={12} className="inline-block mr-1.5 -mt-0.5 text-warning" />
        <strong className="font-semibold">Demo:</strong> {DEMO_CAMP_NAME} is made up.{aiNote}
      </p>
      <DemoViewAs people={people} current={current} />
      <form action={restartDemo}>
        <button type="submit" className="h-7 text-[13px] font-semibold underline underline-offset-4">Start over</button>
      </form>
    </div>
  );
}
