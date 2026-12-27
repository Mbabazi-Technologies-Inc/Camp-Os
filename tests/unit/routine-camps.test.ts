import assert from "node:assert/strict";
import { test } from "node:test";
import { demoFrom } from "../../lib/demo/store";
import { generateRoutineTasks } from "../../lib/routine-tasks";

// The daily job can see every camp, so each camp's routines must stay its own.
test("creating one camp's routine tasks never touches another camp, and twice is the same as once", async () => {
  const store = { from: (table: string) => demoFrom(table) } as unknown as Parameters<typeof generateRoutineTasks>[0];
  const day = "2031-07-07";
  for (const camp of ["camp-one", "camp-two"]) {
    await demoFrom("staff").insert({ id: `staff-${camp}`, camp_id: camp, first_name: camp, last_name: "X", team: "Kitchen" });
    await demoFrom("routines").insert({
      id: `routine-${camp}`, camp_id: camp, title: camp, target_type: "team", target_team: "Kitchen", target_staff_id: null,
      frequency: "daily", weekdays: null, starts_on: "2031-01-01", ends_on: null, active: true, priority: "medium", checklist: null,
    });
  }
  assert.equal(await generateRoutineTasks(store, "camp-one", day), 1);
  assert.equal(await generateRoutineTasks(store, "camp-one", day), 0);
  const { data } = (await demoFrom("tasks").select("*").eq("due_date", day)) as unknown as { data: { camp_id: string; assigned_to: string }[] };
  assert.deepEqual(data.map((t) => [t.camp_id, t.assigned_to]), [["camp-one", "staff-camp-one"]]);
});
