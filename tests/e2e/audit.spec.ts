import { expect, test } from "@playwright/test";

test("other websites can't frame the app, and signed-out visitors get the logo", async ({ request, page }) => {
  const login = await request.get("/login");
  expect(login.headers()["x-frame-options"]).toBe("DENY");
  expect(login.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(login.headers()["x-content-type-options"]).toBe("nosniff");
  expect(login.headers()["x-powered-by"]).toBeUndefined();

  await page.goto("/login");
  const addresses = await page.evaluate(() => [
    document.querySelector<HTMLLinkElement>('link[rel="icon"]')!.href,
    document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')!.href,
    document.querySelector<HTMLMetaElement>('meta[property="og:image"]')!.content,
  ]);
  for (const address of [...addresses, "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png"]) {
    const { pathname, search } = new URL(address, page.url());
    const image = await request.get(pathname + search, { maxRedirects: 0 });
    expect(image.status(), pathname).toBe(200);
    expect(image.headers()["content-type"], pathname).toBe("image/png");
  }
});

test("only directors can add, change or delete staff records", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/people/staff");
  await expect(page.getByText("Add staff member").first()).toBeVisible();

  await page.context().addCookies([{ name: "millstream_demo_view_as", value: "demo-staff-2", url: new URL(page.url()).origin }]);
  await page.goto("/people/staff");
  await expect(page.getByRole("heading", { level: 1, name: "Staff" })).toBeVisible();
  await expect(page.getByText("Add staff member")).toHaveCount(0);
  await page.goto("/people/staff/demo-staff-2");
  await expect(page.getByText("Only a director can change staff records.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete staff member" })).toHaveCount(0);
});

test("staff open the parent inbox only when a director lets them", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  const viewAs = { name: "millstream_demo_view_as", value: "demo-staff-3", url: new URL(page.url()).origin };
  const inboxLinks = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /Inbox/ });
  await expect(inboxLinks.filter({ visible: true })).toHaveCount(1);
  await page.goto("/email-assistant");
  const email = await page.locator('a[href^="/email-assistant/"]:not([href$="/new"])').first().getAttribute("href");

  await page.context().addCookies([viewAs]);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1 })).not.toContainText("waiting");
  await expect(page.getByText(/Waiting for a reply|ready to check|private and need|Start checking/)).toHaveCount(0);
  await expect(inboxLinks).toHaveCount(0);
  for (const path of ["/email-assistant", "/email-assistant/new", email!]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/dashboard/);
  }
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: /the inbox$/ })).toHaveCount(0);

  // The director lets one person in, and can take it back.
  await page.context().clearCookies({ name: viewAs.name });
  await page.goto("/settings");
  const person = page.getByRole("listitem").filter({ hasText: "Dana Brooks" });
  await person.getByRole("button", { name: "Let Dana Brooks open the inbox" }).click();
  await expect(person).toContainText("Staff, can open the inbox");
  await person.getByRole("button", { name: "Stop Dana Brooks opening the inbox" }).click();
  await expect(person).not.toContainText("can open the inbox");
});
