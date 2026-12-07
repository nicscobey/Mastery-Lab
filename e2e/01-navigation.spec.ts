import { expect, test } from "@playwright/test";
import { card, settled } from "./helpers";
import { authFile, seed } from "./seed-data";

// Browser test list items 1-9: My Classes, old links, the period page, Overview.
test.use({ storageState: authFile("teacher") });
const { chem } = seed;
const [p2, p3, p5] = chem.periods;
const overview = `/classes/${chem.id}`;
const periodUrl = (id: string) => `/classes/${chem.id}/periods/${id}`;

test("1. My Classes links to Overview, Units and each period", async ({ page }) => {
  await page.goto("/classes");
  const header = page.getByTestId("course-card").filter({ hasText: chem.name });
  await expect(header.getByRole("link", { name: chem.name })).toHaveAttribute("href", overview);
  await expect(header.getByRole("link", { name: "Overview" })).toHaveAttribute("href", overview);
  await expect(header.getByRole("link", { name: "Units" })).toHaveAttribute("href", `${overview}/units`);
  const courseCard = page.locator("section").filter({ has: header });
  await expect(courseCard.getByRole("link", { name: /Period 2/ })).toHaveAttribute("href", periodUrl(p2.id));
  await courseCard.getByRole("link", { name: /Period 3/ }).click();
  await expect(page).toHaveURL(periodUrl(p3.id));
});

test("3. an old period link redirects to the period's new address", async ({ page }) => {
  await page.goto(`/classes/${p2.id}`);
  await expect(page).toHaveURL(periodUrl(p2.id));
});

test("4. a practice's period page links to the period page", async ({ page }) => {
  await page.goto(`${overview}/practice/${chem.practice.molesPractice}/periods/${p2.id}`);
  await page.getByRole("link", { name: /’s page/ }).click();
  await expect(page).toHaveURL(periodUrl(p2.id));
});

test("5. /question-bank/[skill] redirects to the skill page in its home class", async ({ page }) => {
  await page.goto(`/question-bank/${chem.skills.moleConv}`);
  await expect(page).toHaveURL(`${overview}/skills/${chem.skills.moleConv}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mole conversions");
});

test("6. the period page: back link, join code, roster, Go to Units", async ({ page }) => {
  await page.goto(periodUrl(p2.id));
  await expect(page.getByText(/join code/i).first()).toBeVisible();
  await expect(page.getByText(/student-/).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to Units" })).toHaveAttribute("href", `${overview}/units`);
  await page.getByRole("main").getByRole("link", { name: chem.name }).first().click();
  await expect(page).toHaveURL(overview);
});

test("7. the Overview header and tabs", async ({ page }) => {
  await page.goto(overview);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(chem.name);
  await expect(page.getByText("Periods 2, 3, 5 · 8 students · Now teaching Unit 2: Moles")).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Class" });
  await expect(tabs.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("link", { name: "Units" }).click();
  await expect(page).toHaveURL(`${overview}/units`);
});

test("8. period chips filter Coming up", async ({ page }) => {
  await page.goto(overview);
  await settled(page);
  const coming = card(page, "Coming up");
  await expect(coming.getByText("Moles practice")).toBeVisible();
  await expect(coming.getByText("P2 · P3")).toBeVisible();
  await expect(coming.getByText("Atoms review")).toBeVisible();
  await page.getByRole("group", { name: "Show period" }).getByRole("link", { name: "P5", exact: true }).click();
  await expect(page).toHaveURL(`${overview}?period=${p5.id}`);
  await expect(coming.getByText("Atoms review")).toBeVisible();
  await expect(coming.getByText("Moles practice")).toHaveCount(0);
  await page.getByRole("link", { name: "All periods" }).click();
  await expect(coming.getByText("Moles practice")).toBeVisible();
});

test("9. the current unit's skill proficiency", async ({ page }) => {
  await page.goto(overview);
  const prof = card(page, "Unit 2: Moles · skill proficiency");
  await expect(prof.getByRole("link", { name: "Mole conversions" })).toBeVisible();
  await expect(prof.getByRole("link", { name: "Molar mass" })).toBeVisible();
  await expect(prof.getByRole("link", { name: "Open unit →" })).toHaveAttribute("href", `${overview}/units`);
  await prof.getByRole("link", { name: "Mole conversions" }).click();
  await expect(page).toHaveURL(`${overview}/skills/${chem.skills.moleConv}`);
});
