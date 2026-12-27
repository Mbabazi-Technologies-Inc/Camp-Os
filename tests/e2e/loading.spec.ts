import { expect, test } from "@playwright/test";

// The service worker fetches pages itself, which would slip past the hold below.
test.use({ serviceWorkers: "block" });

// A loading screen that keeps an older layout flashes the old design before every page. So hold each page
// back, and check its placeholder title sits where the real title then appears.
for (const [path, from] of [
  ["/dashboard", "/tasks"],
  ["/tasks", "/dashboard"],
  ["/email-assistant", "/dashboard"],
  ["/knowledge-base", "/dashboard"],
  ["/people", "/dashboard"],
  ["/groups", "/dashboard"],
  ["/chat/office", "/chat"],
]) {
  test(`${path}: the loading screen matches the page`, async ({ page, isMobile }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Open the demo" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    // On a phone, People and Groups are opened from "More".
    await page.goto(isMobile && ["/people", "/groups"].includes(path) ? "/more" : from);
    await page.waitForLoadState("networkidle"); // the loading screen is fetched ahead, like in real use

    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(
      (url) => url.pathname === path,
      async (route) => {
        if (!route.request().headers()["next-router-prefetch"]) await held;
        await route.continue();
      }
    );
    await page.locator(`a[href="${path}"]`).filter({ visible: true }).first().click();

    const placeholder = page.getByRole("status", { name: "Loading" });
    await expect(placeholder).toBeVisible();
    const before = (await placeholder.locator(".skeleton").first().boundingBox())!;
    release();
    const title = page.getByRole("main").getByRole("heading", { level: 1 });
    await expect(title).toBeVisible();
    await expect(placeholder).toHaveCount(0);
    const after = (await title.boundingBox())!;
    expect(Math.abs(before.x - after.x), "left edge").toBeLessThanOrEqual(12);
    expect(Math.abs(before.y - after.y), "top edge").toBeLessThanOrEqual(12);
  });
}
