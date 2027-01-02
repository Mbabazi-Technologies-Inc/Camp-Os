import { expect, test } from "@playwright/test";

// Notices from "Camp office" are written by the server, because the database
// refuses them from a signed-in person (tests/db/staff-access.test.sql).
test("the app still posts its own camp office notice when staff pin a message", async ({ page, isMobile }) => {
  test.skip(isMobile, "pinning is hidden on touch screens");
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.context().addCookies([{ name: "millstream_demo_view_as", value: "demo-staff-3", url: new URL(page.url()).origin }]);
  await page.goto("/chat/office");
  const notice = page.getByText(/pinned a message to the top of this channel/);
  const before = await notice.count();
  // The button only shows while the message is hovered.
  const message = page.locator("article").filter({ has: page.locator('button[title="Pin to channel"]') }).last();
  await message.hover();
  await message.getByRole("button", { name: "Pin to channel" }).click();
  await expect(notice).toHaveCount(before + 1);
});
