import { expect, test } from "@playwright/test";

// Issue #16: a camp's registration portal link lives in Settings, and drafts
// for form, payment and account questions point parents to it.
test("demo: Settings shows the registration portal and billing drafts link to it", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Explore the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  await page.goto("/settings");
  const field = page.getByLabel("Registration portal link");
  await expect(field).toHaveValue("https://register.example.com/demo-camp");

  // Only http(s) links are accepted; the saved link is left unchanged.
  await field.fill("javascript:alert(1)");
  await page.getByRole("button", { name: "Save link" }).click();
  await expect(page.getByText("must start with https:// or http://")).toBeVisible();
  await expect(page.getByLabel("Registration portal link")).toHaveValue("https://register.example.com/demo-camp");

  await page.goto("/email-assistant/new");
  await page.locator("#sender_name").fill("Jordan Parker");
  await page.locator('[name="sender_email"]').fill("jordan@example.com");
  await page.locator("#subject").fill("Balance question");
  await page.locator('[name="original_email"]').fill("Hi, when is the balance due, and can I pay it in two instalments?");
  await page.getByRole("button", { name: /Categorize/ }).click();

  await expect(page).toHaveURL(/\/email-assistant\/(?!new\b)[^/?]+$/);
  await expect(page.locator('[name="edited_draft"]')).toHaveValue(/register\.example\.com\/demo-camp/);
});
