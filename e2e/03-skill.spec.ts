import { expect, type Page, test } from "@playwright/test";
import { acceptConfirm, card, material, unitChosen } from "./helpers";
import { authFile, seed } from "./seed-data";

// Browser test list items 19-25: the skill page, sharing and copying.
test.use({ storageState: authFile("teacher") });
test.describe.configure({ mode: "serial" });
const { chem, phys } = seed;
const skillUrl = (courseId: string, skillId: string) => `/classes/${courseId}/skills/${skillId}`;
const moleConv = skillUrl(chem.id, chem.skills.moleConv);

const chooseClass = async (page: Page, label: string, className: string, button: string) => {
  // Visible only: after a redirect the previous page can stay in the DOM, hidden.
  await page.getByLabel(label).filter({ visible: true }).selectOption({ label: className });
  await page.getByRole("button", { name: button, exact: true }).filter({ visible: true }).click();
};

test("19. breadcrumb, title, Edit", async ({ page }) => {
  await page.goto(moleConv);
  const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs.getByRole("link", { name: chem.name })).toHaveAttribute("href", `/classes/${chem.id}`);
  await expect(crumbs.getByRole("link", { name: "Units" })).toHaveAttribute("href", `/classes/${chem.id}/units`);
  await expect(unitChosen(page)).toHaveText("Unit 2: Moles");
  await expect(crumbs).toContainText("Mole conversions");
  await expect(page.getByText("Skill", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Edit", exact: true }).first().click();
  await expect(page).toHaveURL(`${moleConv}/edit`);
});

test("20. stat cards: questions, proficient this year, used in", async ({ page }) => {
  await page.goto(moleConv);
  await expect(card(page, "Questions").first()).toBeVisible();
  await expect(page.getByText("12 active")).toBeVisible();
  await expect(page.getByText("Ready for practice (10 needed)")).toBeVisible();
  const prof = page.locator("section").filter({ has: page.getByRole("heading", { name: "Proficient this year" }) });
  await expect(prof).toContainText(/\d+%|—/);
  await expect(prof).toContainText(/P2 .* · P3 /);
  const used = page.locator("section").filter({ has: page.getByRole("heading", { name: "Used in" }) });
  await expect(used.getByRole("link", { name: "Moles practice" })).toHaveAttribute(
    "href",
    `/classes/${chem.id}/practice/${chem.practice.molesPractice}`,
  );

  await page.goto(skillUrl(chem.id, chem.skills.gasLaws));
  await expect(page.getByText("6 active")).toBeVisible();
  await expect(page.getByText("4 more needed for practice (10 needed)")).toBeVisible();
  await expect(page.getByText("No practice in this class uses it yet.")).toBeVisible();
  await expect(page.getByText("Not in any assigned practice yet")).toBeVisible();
});

test("21. question filters and an opened question", async ({ page }) => {
  await page.goto(moleConv);
  await expect(page.locator("li[id^='q-']")).toHaveCount(12);
  await page.getByRole("link", { name: "Drafts (0)" }).click();
  await expect(page).toHaveURL(`${moleConv}?status=draft`);
  await expect(page.getByText("No drafts.")).toBeVisible();
  await page.getByRole("link", { name: "Active (12)" }).click();

  // The seeded answers vary by run: take a question with 5+ answers and a
  // wrong pick (a percentage under 100%).
  const row = page.locator("li[id^='q-']").filter({ hasText: /(^|\D)\d{1,2}%/ }).first();
  await row.locator("summary").first().click();
  await expect(row.getByText("Correct", { exact: true })).toBeVisible();
  await row.getByText("Show by period").click();
  await expect(row).toContainText(/P2 (\d+%|—)/);
  // Each seeded wrong answer is "Wrong answer A", so the most-picked one shows.
  await expect(row.getByText(/\d+% chose this/)).toBeVisible();
  await expect(row.getByRole("button", { name: "Duplicate to revise" })).toBeVisible();
  await expect(page.getByText(/Correct this year counts practice answers/)).toBeVisible();
});

test("22. share with another class: both classes show it, with the shared note", async ({ page }) => {
  await page.goto(moleConv);
  await chooseClass(page, "Share with another class", phys.name, "Share");
  // The page refreshes with the share.
  await expect(page.getByText(`Shared with ${phys.name}`).first()).toBeVisible();
  await expect(page.getByText(`This skill is shared, so changes also apply in ${phys.name}.`)).toBeVisible();

  await page.goto(`/classes/${phys.id}/materials`);
  await material(page, "Mole conversions").getByRole("link").first().click();
  await expect(page).toHaveURL(skillUrl(phys.id, chem.skills.moleConv));
  await expect(page.getByText(`Shared with ${chem.name}`).filter({ visible: true }).first()).toBeVisible();

  // The editing pages name only the other classes.
  for (const url of [`${moleConv}/edit`, `${moleConv}/questions/new`]) {
    await page.goto(url);
    await expect(page.getByText(/This skill is shared, so changes also apply in/)).toHaveText(
      `This skill is shared, so changes also apply in ${phys.name}.`,
    );
  }
  await page.goto(`${skillUrl(phys.id, chem.skills.moleConv)}/edit`);
  await expect(page.getByText(/This skill is shared, so changes also apply in/)).toHaveText(
    `This skill is shared, so changes also apply in ${chem.name}.`,
  );
});

test("23. stop sharing, from the second class and from the home class", async ({ page }) => {
  await page.goto(skillUrl(phys.id, chem.skills.moleConv));
  await expect(page.getByText(`Shared from ${chem.name}.`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Archive skill" })).toHaveCount(0);
  await page.getByRole("button", { name: "Stop sharing with this class" }).click();
  await acceptConfirm(page, `Remove this skill from ${phys.name}? It stays in ${chem.name}.`);
  await expect(page).toHaveURL(moleConv);

  await chooseClass(page, "Share with another class", phys.name, "Share");
  await expect(page.getByText(`Shared with ${phys.name}`).first()).toBeVisible();
  await page.getByRole("button", { name: "Stop sharing", exact: true }).click();
  await acceptConfirm(page, `Stop sharing this skill with ${phys.name}? It stays here.`);
  await expect(page.getByText(`Shared with ${phys.name}`)).toHaveCount(0);
});

test("24. copy to another class opens the copy", async ({ page }) => {
  await page.goto(moleConv);
  await chooseClass(page, "Copy to another class", phys.name, "Copy");
  await expect(page).toHaveURL(new RegExp(`/classes/${phys.id}/skills/(?!${chem.skills.moleConv})[0-9a-f-]{36}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mole conversions");
  await expect(page.getByText("12 active").filter({ visible: true })).toBeVisible();
  await expect(page.getByText(/Shared with/)).toHaveCount(0);
});

test("25. archive only from the home class", async ({ page }) => {
  const sig = skillUrl(chem.id, chem.skills.sigFigs);
  await page.goto(sig);
  await chooseClass(page, "Share with another class", phys.name, "Share");
  await expect(page.getByText(`Shared with ${phys.name}`).first()).toBeVisible();
  await page.getByRole("button", { name: "Archive skill" }).click();
  await acceptConfirm(page, /^Archive this skill\?/);
  await expect(page.getByText("This skill is archived. Unarchive it to add or change questions.")).toBeVisible();

  await page.goto(skillUrl(phys.id, chem.skills.sigFigs));
  await expect(page.getByText(`This skill is archived. It can be unarchived from ${chem.name}.`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Unarchive" })).toHaveCount(0);

  await page.goto(sig);
  await page.getByRole("button", { name: "Unarchive" }).click();
  await expect(page.getByRole("button", { name: "Archive skill" })).toBeVisible();
});
