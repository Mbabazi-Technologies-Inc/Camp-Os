import { expect, test } from "@playwright/test";

// The core promise of CampFlow: a parent email comes in, the app triages it
// and drafts a reply, and nothing goes anywhere until a human approves it.

test("signed-out visitors are sent to the login page", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
});

test("demo: paste an email, get a draft, approve it", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  await page.goto("/email-assistant/new");
  await page.locator("#sender_name").fill("Jordan Parker");
  await page.locator('[name="sender_email"]').fill("jordan@example.com");
  await page.locator("#subject").fill("Early pickup Friday");
  await page
    .locator('[name="original_email"]')
    .fill("Hi, I need to pick up Sam at 1pm on Friday for a dentist appointment. Who do I check out with?");
  await page.getByRole("button", { name: "Write a reply" }).click();

  // Lands on the draft review page with a reply waiting for approval.
  await expect(page).toHaveURL(/\/email-assistant\/(?!new\b)[^/?]+$/);
  await expect(page.getByText("Early pickup Friday").first()).toBeVisible();
  const approve = page.getByRole("button", { name: "Looks good, copy" });
  await expect(approve).toBeVisible();
  const own = page.url();
  const reply = await page.locator("#edited_draft").inputValue();

  // One tap copies the reply, adds the follow-up task and opens the next email.
  await approve.click();
  await expect(page.getByRole("status").filter({ hasText: "Task added." })).toBeVisible();
  await expect(page).not.toHaveURL(own);
  // The next email is open, so the page says whose reply was copied. The
  // address holds only an id: names and addresses would end up in server logs.
  await expect(page.getByRole("status").filter({ hasText: "Paste it into your reply to Jordan Parker, jordan@example.com" })).toBeVisible();
  expect(page.url()).toContain(`copied=${own.split("/").pop()}`);
  expect(decodeURIComponent(page.url())).not.toMatch(/jordan/i);
  // Windows line endings aside, what's on the clipboard is the reply.
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, "")).toBe(reply);
  await page.goto(own);
  await expect(page.getByRole("heading", { name: "Your reply" })).toBeVisible();
});

test("demo: a copied reply names its family while another family's email is open", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  for (const [name, address] of [["Priya First", "priya@example.com"], ["Omar Second", "omar@example.com"]]) {
    await page.goto("/email-assistant/new");
    await page.locator("#sender_name").fill(name);
    await page.locator('[name="sender_email"]').fill(address);
    await page.locator('[name="original_email"]').fill("What should we pack for camp?");
    await page.getByRole("button", { name: "Write a reply" }).click();
    // While checking, both the name and the address are on screen.
    await expect(page.getByText(`${name}, ${address}`).first()).toBeVisible();
  }

  // Omar's email is newest, so Priya's comes up next.
  await page.getByRole("button", { name: "Looks good, copy" }).click();
  await expect(page.getByText("Priya First, priya@example.com").first()).toBeVisible();
  const copied = page.getByRole("status").filter({ hasText: "Copied." });
  await expect(copied).toHaveText("Copied. Paste it into your reply to Omar Second, omar@example.com");

  // Moving on without copying clears it.
  await page.getByRole("link", { name: /^Skip/ }).filter({ visible: true }).click();
  await expect(page.getByText("Priya First, priya@example.com")).toHaveCount(0);
  await expect(copied).toHaveCount(0);
});

test("demo: Start over puts the sample camp back", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  const title = `Left over ${Date.now()} ${test.info().project.name}`;
  await page.getByRole("textbox", { name: "New task" }).fill(title);
  await page.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByText(title)).toBeVisible();
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByRole("status").filter({ hasText: "back to the start" })).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
});

test("demo: when copying is blocked, the reply stays on screen to copy by hand", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("blocked")) } });
  });
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/email-assistant/new");
  await page.locator('[name="original_email"]').fill("What should we pack for camp?");
  await page.getByRole("button", { name: "Write a reply" }).click();
  await page.getByRole("button", { name: "Looks good, copy" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Copy the reply from here" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy reply" })).toBeVisible();
});

test("demo: a rental email becomes a reply, a booking and a planned stay", async ({ page }) => {
  const group = `Test${Date.now()} ${test.info().project.name} Church`;
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  await page.goto("/email-assistant/new");
  await page.locator("#sender_name").fill("Priya Shah");
  await page.locator('[name="original_email"]').fill("Hello, could our youth group book the lodge from April 9 to April 11? There are 40 people. What are your rates?");
  await page.getByRole("button", { name: "Write a reply" }).click();

  await expect(page.locator("#edited_draft")).toHaveValue(/\$95 per person/);
  await expect(page.locator("#edited_draft")).toHaveValue(/confirm whether those dates are open/);
  await expect(page.locator('[name="booking_arrival"]')).toHaveValue(/-04-09$/);
  await expect(page.locator('[name="booking_departure"]')).toHaveValue(/-04-11$/);
  await expect(page.locator("#booking_headcount")).toHaveValue("40");
  await page.locator("#booking_name").fill(group);
  await page.getByRole("button", { name: "Looks good, copy" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Booking added to Groups." })).toBeVisible();

  // It waits as an inquiry, with no jobs handed out, until they say yes.
  await page.goto("/groups");
  await page.getByRole("link", { name: new RegExp(group) }).click();
  await expect(page.getByRole("heading", { name: group })).toBeVisible();
  await expect(page.getByRole("link", { name: "See their email" })).toBeVisible();
  await expect(page.getByText("Plan the menu and order food")).toHaveCount(0);

  await page.getByRole("button", { name: "Confirm and plan the stay" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Confirmed. 7 prep jobs added." })).toBeVisible();
  await expect(page.getByText(/Plan the menu and order food/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm and plan the stay" })).toHaveCount(0);
});

test("demo: a sensitive email is flagged and gets no AI draft", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  await page.goto("/email-assistant/new");
  await page.locator("#sender_name").fill("Jordan Parker");
  await page.locator("#subject").fill("Hike on Thursday");
  await page
    .locator('[name="original_email"]')
    .fill("Sam has a nut allergy and needs his EpiPen with him on the hike.");
  await page.getByRole("button", { name: "Write a reply" }).click();

  await expect(page).toHaveURL(/\/email-assistant\/(?!new\b)[^/?]+$/);
  await expect(page.getByText("Medical: please read this one")).toBeVisible();
  await expect(page.locator("#edited_draft")).toHaveValue(/will follow up with you personally/);
});

test("demo: a general medication-policy question still gets a draft", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  await page.goto("/email-assistant/new");
  await page.locator("#sender_name").fill("Jordan Parker");
  await page.locator("#subject").fill("Medication question");
  await page
    .locator('[name="original_email"]')
    .fill("Hello, how is medication handled at camp? Do campers need to bring their EpiPen?");
  await page.getByRole("button", { name: "Write a reply" }).click();

  await expect(page).toHaveURL(/\/email-assistant\/(?!new\b)[^/?]+$/);
  await expect(page.getByText(/wasn.t sent to the AI/)).toHaveCount(0);
  await expect(page.locator("#edited_draft")).not.toHaveValue(/will follow up with you personally/);
});

test("demo: a reply shows which camp answer it is based on (#37)", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  await page.goto("/email-assistant/new");
  await page.locator('[name="original_email"]').fill("Hello, what is the daily pickup window, and where should we wait?");
  await page.getByRole("button", { name: "Write a reply" }).click();
  await expect(page).toHaveURL(/\/email-assistant\/(?!new\b)[^/?]+$/);
  const sources = page.getByTestId("draft-sources");
  await expect(sources).toContainText("From your camp answers:");
  await expect(sources.getByRole("link", { name: "Daily pickup window" })).toHaveAttribute("href", "/knowledge-base/demo-kb-1");

  await page.goto("/email-assistant/new");
  await page.locator('[name="original_email"]').fill("Do you sell hoodies with the logo on them?");
  await page.getByRole("button", { name: "Write a reply" }).click();
  await expect(page).toHaveURL(/\/email-assistant\/(?!new\b)[^/?]+$/);
  await expect(page.getByTestId("draft-sources")).toContainText("No camp answer found");
});
