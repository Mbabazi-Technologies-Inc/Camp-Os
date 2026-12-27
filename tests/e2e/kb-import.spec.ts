import { expect, test } from "@playwright/test";

// Issue #13: a director brings in the answers from the camp's FAQ page,
// checks them, and saves. Demo mode reads a bundled sample page, so this
// runs offline. The time from pasting the address to saved entries is the
// setup-time measure Research asked for.

async function startDemo(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test("demo: import a FAQ page, review it, save it", async ({ page }, testInfo) => {
  await startDemo(page);
  await page.goto("/knowledge-base");
  await page.getByRole("link", { name: /Bring in from our website/ }).click();
  await expect(page).toHaveURL(/\/knowledge-base\/import$/);

  const started = Date.now();
  await page.locator("#url").fill("samplepines.example/faq");
  await page.getByRole("button", { name: "Find questions" }).click();
  await expect(page.getByRole("heading", { name: "Found 14 answers" })).toBeVisible();

  // Nothing is saved yet; the director can drop or edit entries first.
  await page.getByRole("checkbox", { name: 'Include "Is there a bus to camp?"' }).uncheck();
  await page.getByRole("button", { name: "Save these answers" }).click();

  await expect(page).toHaveURL(/\/knowledge-base(\?.*)?$/);
  await expect(page.getByText("What time is sign-in and sign-out?")).toBeVisible();
  await expect(page.getByText("Is there a bus to camp?")).toHaveCount(0);
  const seconds = (Date.now() - started) / 1000;
  testInfo.annotations.push({ type: "setup-time", description: `${seconds.toFixed(1)} s for 13 entries` });
  console.log(`[${testInfo.project.name}] FAQ import: paste to saved in ${seconds.toFixed(1)} s`);
  expect(seconds).toBeLessThan(30);
});

test("demo: a private address is refused before anything is fetched", async ({ page }) => {
  await startDemo(page);
  await page.goto("/knowledge-base/import");
  await page.locator("#url").fill("http://192.168.0.1/faq");
  await page.getByRole("button", { name: "Find questions" }).click();
  await expect(page.getByText("Only public web pages can be imported.")).toBeVisible();
});

// Research, 19 Dec: some camp sites show servers a security check instead of
// the page. The director is told why and can paste the FAQ text instead.
test("demo: a security-check page opens the paste box, and pasted text imports", async ({ page }) => {
  await startDemo(page);
  await page.goto("/knowledge-base/import");
  await page.locator("#url").fill("https://example.org/blocked-faq");
  await page.getByRole("button", { name: "Find questions" }).click();
  await expect(page.getByText(/security check stopped us from reading this page/)).toBeVisible();
  await expect(page.locator("#text")).toBeVisible();

  await page.locator("#text").fill(
    [
      "Is there a canteen at camp?",
      "Yes. Campers can buy snacks at the tuck shop after lunch.",
      "Can parents visit mid-week?",
      "Visits are on the middle Wednesday from 3 to 5 pm.",
    ].join("\n")
  );
  await page.getByRole("button", { name: "Find questions in text" }).click();
  await expect(page.getByRole("heading", { name: "Found 2 answers" })).toBeVisible();
  await page.getByRole("button", { name: "Save these answers" }).click();
  await expect(page).toHaveURL(/\/knowledge-base(\?.*)?$/);
  await expect(page.getByText("Is there a canteen at camp?")).toBeVisible();
});

test("demo: several addresses import together; a blocked page is listed", async ({ page }) => {
  await startDemo(page);
  await page.goto("/knowledge-base/import");
  await page.locator("#url").fill("samplepines.example/faq\nsamplepines.example/health\nexample.org/blocked-fees");
  await page.getByRole("button", { name: "Find questions", exact: true }).click();
  // The two demo pages share their answers, so duplicates are dropped.
  await expect(page.getByRole("heading", { name: "Found 14 answers" })).toBeVisible();
  await expect(page.getByText("From https://samplepines.example/faq").first()).toBeVisible();
  await expect(page.getByRole("list", { name: "Pages we couldn't read" })).toContainText("example.org/blocked-fees");
});

test("demo: the same address on two lines is read once", async ({ page }) => {
  // Codex review on #38.
  await startDemo(page);
  await page.goto("/knowledge-base/import");
  await page.locator("#url").fill("samplepines.example/faq\nsamplepines.example/faq");
  await page.getByRole("button", { name: "Find questions", exact: true }).click();
  // The same address twice is read once, as a single page.
  await expect(page.getByRole("heading", { name: "Found 14 answers" })).toBeVisible();
});

test("demo: pasted heading-style pages, each entry labelled with its page (#41)", async ({ page }) => {
  await startDemo(page);
  await page.goto("/knowledge-base/import");
  await page.getByText("Or paste your FAQ text").click();
  await page.locator("#text").fill(
    [
      "--- page: Good to know ---",
      "Sibling Discount",
      "Families registering two or more campers save on each additional camper.",
      "Homesickness",
      "Counsellors check in with every camper daily. Worried?",
      "Call the office and we will talk it through.",
      "Waiting List",
      "Join the waiting list and we will email you if a spot opens.",
      "--- page: Health ---",
      "Medication",
      "All medication goes to the health centre on arrival in its labelled container.",
      "Food Allergies",
      "Our kitchen prepares separate meals for campers with allergies on their forms.",
      "Swimming",
      "Every camper takes a swim test on the first day at the waterfront.",
    ].join("\n")
  );
  await page.getByRole("button", { name: "Find questions in text" }).click();
  await expect(page.getByRole("heading", { name: "Found 6 answers" })).toBeVisible();
  await expect(page.getByText("From Good to know")).toHaveCount(3);
  await expect(page.getByText("From Health")).toHaveCount(3);
});

test("demo: a pasted page's website menu is skipped and listed (Research 25 Dec)", async ({ page }) => {
  await startDemo(page);
  await page.goto("/knowledge-base/import");
  await page.getByText("Or paste your FAQ text").click();
  const menu = ["Skip to content", "Menu", "Home", "Kids", "Summer Camps", "Rentals", "Beds", "Donate", "Contact"];
  const answers = [
    "Sibling Discount",
    "Families registering two or more campers save on each additional camper.",
    "Waiting List",
    "Join the waiting list and we will email you if a spot opens.",
    "Swimming",
    "Every camper takes a swim test on the first day at the waterfront.",
  ];
  await page.locator("#text").fill([...menu, ...answers].join("\n"));
  await page.getByRole("button", { name: "Find questions in text" }).click();
  await expect(page.getByRole("heading", { name: "Found 3 answers" })).toBeVisible();
  await expect(page.locator("#title-0")).toHaveValue("Sibling Discount");
  await page.getByText("Skipped 9 menu lines").click();
  await expect(page.getByRole("list", { name: "Skipped menu lines" }).getByRole("listitem")).toHaveCount(9);
});
