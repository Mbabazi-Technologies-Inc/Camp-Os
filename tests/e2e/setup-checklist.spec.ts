import { expect, test } from "@playwright/test";

// Issue #23: the first-run checklist on Home ticks itself off from real data.
// The demo camp is shared by every test on this server (other tests approve
// drafts too), so this walks forward from whatever state it finds.

test("demo: setup checklist ticks off approvals and can be hidden", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  const checklist = page.getByTestId("setup-checklist");
  await expect(checklist).toBeVisible();
  // The sample camp is named, has answers and a portal link, and has drafts.
  for (const id of ["name", "answers", "portal", "first_email"]) {
    await expect(checklist.locator(`[data-step="${id}"]`)).toHaveAttribute("data-done", "true");
  }

  // Approve drafts until the last step ticks itself off.
  const approveStep = checklist.locator('[data-step="approve"]');
  for (let i = 0; i < 3 && (await approveStep.getAttribute("data-done")) !== "true"; i++) {
    await page.goto("/email-assistant/new");
    await page.locator("#sender_name").fill(`Setup Parent ${i + 1}`);
    await page.locator('[name="sender_email"]').fill(`setup${i + 1}@example.com`);
    await page.locator("#subject").fill("What time is pickup?");
    await page.locator('[name="original_email"]').fill("Hi, what time is pickup on Friday? Thanks!");
    await page.getByRole("button", { name: "Write a reply" }).click();
    await expect(page).toHaveURL(/\/email-assistant\/(?!new\b)[^/?]+$/);
    await page.getByRole("button", { name: "Looks good, copy" }).click();
    await expect(page).toHaveURL(/\/email-assistant/);
    await expect(page.getByRole("status").filter({ hasText: "Copied" })).toBeVisible();
    await page.goto("/dashboard");
  }

  await expect(approveStep).toHaveAttribute("data-done", "true");
  await expect(checklist.getByText("You're set up")).toBeVisible();
  await expect(checklist.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");

  await checklist.getByRole("button", { name: "Hide setup checklist" }).click();
  await expect(page.getByTestId("setup-checklist")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("setup-checklist")).toHaveCount(0);
});
