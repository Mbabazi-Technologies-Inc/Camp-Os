import { expect, test, type Page } from "@playwright/test";

// The app's own date and time pickers, and the banner at the top of each conversation.

async function startDemo(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByText("The demo is back to the start")).toBeVisible();
}

test("a group's dates are picked from the calendar, saved, and can be cleared", async ({ page }) => {
  await startDemo(page);
  await page.goto("/chat/grace-fellowship");
  await page.getByRole("link", { name: "Open booking" }).click();
  await expect(page).toHaveURL(/\/groups\//);

  const arrival = page.locator('[name="arrival_date"]');
  const before = await arrival.inputValue();
  await page.getByRole("button", { name: /^Arrives: / }).click();
  const sheet = page.getByRole("dialog", { name: "Arrives" });
  await expect(sheet).toBeVisible();

  // Keyboard: a week on, then back out without choosing.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(arrival).toHaveValue(before);

  await page.getByRole("button", { name: /^Arrives: / }).click();
  await page.getByRole("button", { name: "Next month" }).click();
  await sheet.getByRole("button", { name: / 15, \d{4}$/ }).click();
  await expect(sheet).toBeHidden();
  await expect(arrival).toHaveValue(/-15$/);
  const picked = await arrival.inputValue();
  expect(picked > before).toBe(true);

  await page.getByRole("button", { name: /^Leaves: / }).click();
  await page.getByRole("dialog", { name: "Leaves" }).getByRole("button", { name: "No date" }).click();
  await expect(page.locator('[name="departure_date"]')).toHaveValue("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator('[name="departure_date"]')).toHaveValue("");
  await page.reload();
  await expect(arrival).toHaveValue(picked);
});

test("a task's time is picked by hour, minutes and AM or PM, and saved", async ({ page }) => {
  await startDemo(page);
  await page.goto("/tasks");
  await page.locator('a[href^="/tasks/demo-"]').first().click();
  await expect(page).toHaveURL(/\/tasks\/demo-/);
  const time = page.locator('[name="due_time"]');
  const opener = page.getByRole("button", { name: /^Due by: / });
  await opener.click();
  const sheet = page.getByRole("dialog", { name: "Due by" });
  await sheet.getByRole("group", { name: "Hour" }).getByRole("button", { name: "3", exact: true }).click();
  await expect(time).toHaveValue("15:00"); // afternoon is the likely one
  await sheet.getByRole("button", { name: ":45" }).click();
  await sheet.getByRole("button", { name: "AM" }).click();
  await expect(time).toHaveValue("03:45");
  await sheet.getByRole("button", { name: "PM" }).click();
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(opener).toHaveAccessibleName("Due by: 3:45 PM");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("3:45", { exact: false }).first()).toBeVisible();
  await page.reload();
  await expect(time).toHaveValue(/^15:45/);
});

test("the board page can't be asked for days that haven't happened", async ({ page }) => {
  await startDemo(page);
  await page.goto("/records");
  await page.getByRole("button", { name: /^To: / }).click();
  const sheet = page.getByRole("dialog", { name: "To" });
  await expect(sheet.getByRole("button", { name: "Next month" })).toBeDisabled();
  await expect(sheet.getByRole("button", { name: "No date" })).toHaveCount(0);
});

test("each conversation's banner names it once, and a group's shows the booking", async ({ page }) => {
  await startDemo(page);
  await page.goto("/chat/office");
  await expect(page.getByRole("heading", { level: 1, name: "office" })).toBeVisible();
  await page.goto("/chat/grace-fellowship");
  await expect(page.getByRole("heading", { level: 1, name: "Grace Fellowship youth retreat" })).toBeVisible();
  await expect(page.getByText(/nights?, \d+ people/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Open booking" })).toHaveCount(1);
});
