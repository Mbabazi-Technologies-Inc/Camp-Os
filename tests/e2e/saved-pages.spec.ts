import { expect, test } from "@playwright/test";

// Pages hold parents' emails and children's details, so none may be left behind in the browser.
test("the browser keeps no copies of pages, and clears ones an older version saved", async ({ page, context }) => {
  await page.goto("/manifest.webmanifest");
  await page.evaluate(async () => {
    const old = await caches.open("app-shell-v2");
    await old.put("/email-assistant", new Response("a private email"));
  });

  await page.goto("/login");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => caches.has("app-shell-v2"))).toBe(false);

  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  for (const path of ["/email-assistant", "/people/campers", "/dashboard"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  expect(await page.evaluate(() => caches.keys())).toEqual([]);

  await context.setOffline(true);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Alex/ })).toBeVisible();
});
