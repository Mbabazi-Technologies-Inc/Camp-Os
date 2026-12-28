import { expect, test } from "@playwright/test";

test("a director copies an invite link, and it opens a sign-up page", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/settings");
  await page.getByLabel("Invite a teammate by email").fill("new-helper@example.com");
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  await expect(page.getByText(/Copy the link beside new-helper@example.com/)).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: "new-helper@example.com" });
  await expect(row.getByRole("button", { name: "Copy invite link" })).toBeVisible();
  const link = (await row.locator("code").innerText()).trim();
  expect(link).toMatch(/^https?:\/\/[^/]+\/invite\/[0-9a-f-]{36}$/);
  const { origin, pathname } = new URL(link);
  expect(origin).toBe(new URL(page.url()).origin);

  // Someone who already has a camp is told why the link won't work for them.
  await page.goto(pathname);
  await expect(page.getByRole("heading", { level: 1, name: "You already belong to a camp" })).toBeVisible();

  // Staff never see the links.
  await page.context().addCookies([{ name: "millstream_demo_view_as", value: "demo-staff-3", url: origin }]);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await expect(page.getByText("/invite/")).toHaveCount(0);

  // The invited person is signed out.
  await page.context().clearCookies();
  await page.goto(pathname);
  await expect(page.getByRole("heading", { level: 1, name: "Join your camp" })).toBeVisible();
  await expect(page.getByLabel("Camp name")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", `/login?redirectTo=${encodeURIComponent(pathname)}`);

  await page.goto("/invite/half-a-link");
  await expect(page.getByRole("heading", { level: 1, name: "This link isn't complete" })).toBeVisible();
});
