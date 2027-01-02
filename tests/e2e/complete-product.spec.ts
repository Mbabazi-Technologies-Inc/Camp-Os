import { expect, test, type Page } from "@playwright/test";

// The parts a camp needs beyond the inbox itself: forwarding, private emails,
// the board page, handbook PDFs, the legal pages and staff limits.

async function startDemo(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByText("The demo is back to the start")).toBeVisible();
}

test("privacy and terms open without signing in and say what they must", async ({ page }) => {
  await page.goto("/privacy");
  await expect(page.getByText("Draft, pending legal review")).toBeVisible();
  for (const name of ["Supabase", "OpenAI", "Vercel", "never sends a reply", "ca-central-1"]) {
    await expect(page.getByRole("main").getByText(name).first()).toBeVisible();
  }
  await page.goto("/terms");
  await expect(page.getByText("Draft, pending legal review")).toBeVisible();
  await expect(page.getByText(/never sends email to families/)).toBeVisible();
});

test("webhooks and the daily job refuse callers when they aren't set up", async ({ request }) => {
  expect((await request.post("/api/inbound/email", { data: {} })).status()).toBe(503);
  expect((await request.get("/api/cron/daily")).status()).toBe(503);
});

test("settings: forwarding address, contacts and private emails", async ({ page }) => {
  await startDemo(page);
  await page.goto("/settings");
  await expect(page.getByText(/^sample-pines-\w+@inbox\.example$/)).toBeVisible();

  await page.getByLabel("Health and medication").fill("not a contact");
  await page.getByRole("button", { name: "Save contacts" }).click();
  await expect(page.getByText("Health and medication: enter an email address or a web link.")).toBeVisible();
  await page.getByLabel("Health and medication").fill("health@samplepines.example");
  await page.getByRole("button", { name: "Save contacts" }).click();
  await expect(page.getByText(/Contacts saved/)).toBeVisible();

  await page.getByLabel("Remove the text").selectOption("90");
  await page.getByRole("button", { name: "Save choice" }).click();
  await expect(page.getByText(/cleared once a day/)).toBeVisible();
  await expect(page.getByLabel("Remove the text")).toHaveValue("90");

  // The new contact is in the next holding reply.
  await page.goto("/email-assistant/new");
  await page.locator("#original_email").fill("My son Theo has asthma and uses an inhaler. Who should I tell?");
  await page.getByRole("button", { name: "Write a reply" }).click();
  await expect(page.getByRole("textbox", { name: "A holding reply, for you to finish" })).toHaveValue(/health@samplepines\.example/);
});

test("inbox: private emails are marked and can be shown alone", async ({ page }) => {
  await startDemo(page);
  await page.goto("/email-assistant");
  await expect(page.getByText("Private, needs you").first()).toBeVisible();
  await page.getByRole("link", { name: /Private, not sent to AI/ }).click();
  await expect(page.getByText("Ann Wu")).toBeVisible();
  await expect(page.getByText("Tanya Brooks")).toHaveCount(0);
});

test("approving a reply shows up on the board page and in the spreadsheet", async ({ page }) => {
  await startDemo(page);
  await page.goto("/email-assistant/demo-email-1");
  await page.getByRole("textbox", { name: /reply for you to check/ }).fill("Hi Jordan, 3pm on Friday is fine. See you then.");
  await page.getByRole("button", { name: /Looks good/ }).click();
  await expect(page).not.toHaveURL(/\/demo-email-1(\?|$)/);
  await page.goto("/email-assistant/demo-email-1");
  await expect(page.getByText(/^Approved by /)).toBeVisible();

  await page.goto("/records");
  await expect(page.getByText("Who approved each reply")).toBeVisible();
  await expect(page.getByText(/changed first/).first()).toBeVisible();
  await expect(page.getByText("Jordan Parker")).toHaveCount(0);

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download spreadsheet" }).click();
  const file = await (await download).createReadStream();
  let csv = "";
  for await (const chunk of file) csv += chunk;
  expect(csv).toContain("Approved at,Approved by");
  expect(csv).not.toMatch(/Jordan|3pm/);
});

test("a handbook PDF becomes answers to check", async ({ page }) => {
  await startDemo(page);
  await page.goto("/knowledge-base/import");
  await page.getByLabel("Or your parent handbook").setInputFiles("tests/unit/fixtures/scan.pdf");
  await page.getByRole("button", { name: "Read the handbook" }).click();
  await expect(page.getByText(/That PDF is a scan/)).toBeVisible();
  await page.getByLabel("Or your parent handbook").setInputFiles("tests/unit/fixtures/handbook.pdf");
  await page.getByRole("button", { name: "Read the handbook" }).click();
  await expect(page.getByRole("heading", { name: "Found 3 answers" })).toBeVisible();
  await page.getByRole("button", { name: "Save these answers" }).click();
  await expect(page.getByText("What to pack")).toBeVisible();
});

test("a reply with a blank in it warns before it's used", async ({ page }) => {
  await startDemo(page);
  await page.goto("/email-assistant/demo-email-1");
  const reply = page.getByRole("textbox", { name: /reply for you to check/ });
  await reply.fill("The deposit is [$50].");
  await expect(page.getByText("Fill in [$50] before you use this reply.")).toBeVisible();
  await reply.fill("The deposit is $50.");
  await expect(page.getByText(/Fill in/)).toHaveCount(0);
});

test("staff can't open the board page or change the camp's settings", async ({ page }) => {
  await startDemo(page);
  await page.context().addCookies([{ name: "millstream_demo_view_as", value: "demo-staff-2", url: new URL(page.url()).origin }]);
  await page.goto("/records");
  await expect(page).toHaveURL(/\/dashboard/);
  expect((await page.request.get("/records/export")).status()).toBe(403);
  await page.goto("/settings");
  await expect(page.getByLabel("Camp name")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save contacts" })).toHaveCount(0);
  await expect(page.getByText("Delete this camp")).toHaveCount(0);
});

test("sharing a sample: families are hidden, and it waits for the director to check", async ({ page }) => {
  await startDemo(page);
  await page.goto("/settings/sample");
  // Ann Wu's email is private, so it can't be chosen.
  await expect(page.getByRole("main")).not.toContainText(/peanut/i);
  await expect(page.getByRole("main")).not.toContainText(/Jordan|Maya|Tanya|Northgate/);

  const button = page.getByRole("button", { name: "Download the file" });
  await expect(button).toBeDisabled();
  await page.getByRole("checkbox", { name: /Early pickup Friday/ }).check();
  await page.getByLabel(/Change anything that could identify/).fill("Could I collect my child at 3?");
  await page.getByRole("checkbox", { name: /I've read each one/ }).check();
  const download = page.waitForEvent("download");
  await button.click();
  let text = "";
  for await (const chunk of await (await download).createReadStream()) text += chunk;
  expect(text).toContain("Could I collect my child at 3?");
  expect(text).not.toMatch(/Jordan|Maya/);

  await page.context().addCookies([{ name: "millstream_demo_view_as", value: "demo-staff-2", url: new URL(page.url()).origin }]);
  await page.goto("/settings/sample");
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByText("Share sample emails")).toHaveCount(0);
});

test("a page that isn't there says so and offers a way back", async ({ page }) => {
  await startDemo(page);
  await page.goto("/email-assistant/long-gone");
  await expect(page.getByText("We couldn't find that page")).toBeVisible();
  await page.getByRole("link", { name: "Go to Today" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  expect((await page.goto("/no-such-page"))?.status()).toBe(404);
  await expect(page.getByText("We couldn't find that page")).toBeVisible();
});
