import { expect, test } from "@playwright/test";
import { card, settled } from "./helpers";
import { authFile, seed } from "./seed-data";

// Browser test list items 1-9: My Classes, old links, the Students tab, Overview.
test.use({ storageState: authFile("teacher") });
const { chem } = seed;
const [p2, p3, p5] = chem.periods;
const overview = `/classes/${chem.id}`;
const periodUrl = (id: string) => `/classes/${chem.id}/students?period=${id}`;

test("1. My Classes links to Dashboard, Units and each period's students", async ({ page }) => {
  await page.goto("/classes");
  const header = page.getByTestId("course-card").filter({ hasText: chem.name });
  await expect(header.getByRole("link", { name: chem.name })).toHaveAttribute("href", overview);
  await expect(header.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", overview);
  await expect(header.getByRole("link", { name: "Units" })).toHaveAttribute("href", `${overview}/units`);
  const courseCard = page.locator("section").filter({ has: header });
  await expect(courseCard.getByRole("link", { name: /Period 2/ })).toHaveAttribute("href", periodUrl(p2.id));
  await courseCard.getByRole("link", { name: /Period 3/ }).click();
  await expect(page).toHaveURL(periodUrl(p3.id));
});

test("3. old period links redirect to Students with that period", async ({ page }) => {
  await page.goto(`/classes/${p2.id}`);
  await expect(page).toHaveURL(periodUrl(p2.id));
  await page.goto(`/classes/${chem.id}/periods/${p3.id}`);
  await expect(page).toHaveURL(periodUrl(p3.id));
});

test("4. a practice's period page links to that period's students", async ({ page }) => {
  await page.goto(`${overview}/practice/${chem.practice.molesPractice}/periods/${p2.id}`);
  await page.getByRole("link", { name: /’s students/ }).click();
  await expect(page).toHaveURL(periodUrl(p2.id));
});

test("5. /question-bank/[skill] redirects to the skill page in its home class", async ({ page }) => {
  await page.goto(`/question-bank/${chem.skills.moleConv}`);
  await expect(page).toHaveURL(`${overview}/skills/${chem.skills.moleConv}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mole conversions");
});

test("6. Students with one period: its class code card and only its roster", async ({ page }) => {
  await page.goto(periodUrl(p2.id));
  await expect(page.getByText("Class code · students join from their Home page.")).toHaveCount(1);
  await expect(page.getByTestId(`class-code-${p2.id}`)).toBeVisible();
  await expect(page.getByRole("cell", { name: "P3", exact: true })).toHaveCount(0);
  await expect(page.getByRole("cell", { name: "P2", exact: true }).first()).toBeVisible();
  await page.getByRole("navigation", { name: "Class" }).getByRole("link", { name: "Dashboard" }).click();
  await expect(page).toHaveURL(overview);
});

test("7. the Dashboard header and tabs", async ({ page }) => {
  await page.goto(overview);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(chem.name);
  await expect(page.getByText("Periods 2, 3, 5 · 10 students · Now teaching Unit 2: Moles")).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Class" });
  await expect(tabs.getByRole("link", { name: "Dashboard" })).toHaveAttribute("aria-current", "page");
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
