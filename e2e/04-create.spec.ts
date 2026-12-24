import { expect, test } from "@playwright/test";
import { authFile, seed } from "./seed-data";

// Browser test list items 26-28: creating outside a class page. Since phase 3
// practice and skills are made inside a class; the old "new" addresses go to
// the class, or to My Classes to choose one.
const { chem } = seed;

test.describe("a teacher with classes", () => {
  test.use({ storageState: authFile("teacher") });

  // Only admins make classes (docs/school-years-design.md §4). Made classes: 95-school-years.
  test("the old New class address goes to My Classes, which says who to ask", async ({ page }) => {
    await page.goto("/classes/new");
    await expect(page).toHaveURL("/classes");
    await expect(page.getByTestId("ask-admin")).toContainText("Only your school’s admin can make one and add you to it.");
    await expect(page.getByRole("link", { name: /New class/ })).toHaveCount(0);
  });

  test("26. the old New practice address asks to choose a class first", async ({ page }) => {
    await page.goto("/reviews/new");
    await expect(page).toHaveURL("/classes?choose=practice");
    await expect(page.getByRole("status")).toHaveText(
      "Choose a class first: practice is made inside a class, from its Units tab.",
    );
  });

  test("26. an old + New link with ?class= makes a draft practice in that class and unit", async ({ page }) => {
    await page.goto(`/reviews/new?class=${chem.id}&unit=${chem.units.atoms}`);
    // The first visit compiles the page in dev: allow for it.
    await expect(page).toHaveURL(new RegExp(`/classes/${chem.id}/practice/[0-9a-f-]{36}(\\?new=1)?$`), { timeout: 90_000 });
    // A new draft's name is selected, ready to type over; then the page takes ?new=1 off its address (so it may be gone already).
    const name = page.getByTestId("practice-name");
    await expect(name).toHaveValue("Untitled practice");
    await expect(name).toBeFocused();
    expect(await name.evaluate((el: HTMLInputElement) => el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0))).toBe("Untitled practice");
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Unit 1: Atoms");
  });

  test("26. New skill from a class's + New lands on its skill page in that unit", async ({ page }) => {
    await page.goto(`/classes/${chem.id}/skills/new?unit=${chem.units.gases}`);
    await expect(page.getByText(`In ${chem.name} · Unit 3: Gases`)).toBeVisible();
    await page.getByLabel("Title").fill("Ideal gas law");
    await page.getByRole("button", { name: "Create skill" }).click();
    await expect(page).toHaveURL(new RegExp(`/classes/${chem.id}/skills/[0-9a-f-]{36}$`));
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Unit 3: Gases");
    await expect(page.getByText("0 active")).toBeVisible();
  });

  test("28. Canvas import in a class: a new skill there, in a unit you choose", async ({ page }) => {
    await page.goto(`/question-bank/import?class=${chem.id}`);
    await expect(page).toHaveURL(`/classes/${chem.id}/skills/import`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Import from Canvas");
    await expect(page.getByRole("main").getByRole("link", { name: chem.name })).toHaveAttribute("href", `/classes/${chem.id}/units`);
  });
});

test.describe("a teacher with no classes", () => {
  test.use({ storageState: authFile("newTeacher") });

  test("27. is told to choose a class first, and has none", async ({ page }) => {
    for (const [url, kind] of [
      ["/reviews/new", "practice"],
      ["/question-bank/new", "skill"],
    ]) {
      await page.goto(url);
      await expect(page).toHaveURL(`/classes?choose=${kind}`);
      await expect(page.getByRole("status")).toContainText("Choose a class first");
      await expect(page.getByText("You don’t have any classes yet.", { exact: false })).toBeVisible();
      await expect(page.getByRole("link", { name: /New class/ })).toHaveCount(0);
    }
  });
});
