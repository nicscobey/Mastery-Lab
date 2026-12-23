import { expect, test } from "@playwright/test";
import { closeTour } from "./helpers";
import { authFile, seed } from "./seed-data";

// Browser test list items 26-28: creating outside a class page. Since phase 3
// practice and skills are made inside a class; the old "new" addresses go to
// the class, or to My Classes to choose one.
const { chem } = seed;

test.describe("a teacher with classes", () => {
  test.use({ storageState: authFile("teacher") });

  // Roadmap, "Guess the subject from the class name". Nothing is saved.
  test("a new class's subject starts empty and is guessed from its name until the teacher picks one", async ({ page }) => {
    await page.goto("/classes/new");
    const name = page.getByLabel("Class name");
    const subject = page.getByLabel("Subject");
    await expect(subject).toHaveValue("");
    await expect(subject.locator("option:checked")).toHaveText("Choose a subject");

    await name.fill("AP Bio");
    await expect(subject).toHaveValue("biology");
    await expect(page.getByTestId("subject-guessed")).toHaveText("Guessed from the name. Change it if it’s wrong.");
    await name.fill("Honors Chem");
    await expect(subject).toHaveValue("chemistry");
    // Nothing matches: empty again, and saving asks for one.
    await name.fill("Advisory");
    await expect(subject).toHaveValue("");
    await expect(page.getByTestId("subject-guessed")).toHaveCount(0);

    // Once the teacher picks, the name no longer changes it.
    await subject.selectOption("physics");
    await name.fill("AP Calculus");
    await expect(subject).toHaveValue("physics");
    await expect(page.getByTestId("subject-guessed")).toHaveCount(0);
  });

  test("a new class asks about late work, with full credit marked Late already picked", async ({ page }) => {
    await page.goto("/classes/new");
    const late = page.getByTestId("late-choice");
    await expect(late.getByRole("radio")).toHaveCount(3);
    await expect(late.getByRole("radio", { name: "Full credit, marked Late" })).toBeChecked();
    // A percent only where points come off.
    const percent = page.getByLabel("Percent off for each day late");
    await expect(percent).toHaveCount(0);
    await late.getByRole("radio", { name: "Take points off late work" }).check();
    await expect(percent).toBeVisible();
    await percent.fill("20");

    // The class starts with it, already in effect.
    await page.getByLabel("Class name").fill("Late choice check");
    await page.getByLabel("Subject").selectOption("chemistry");
    await page.getByRole("button", { name: "Create class" }).click();
    await expect(page).toHaveURL("/classes");
    const href = await page.getByRole("link", { name: "Late choice check", exact: true }).getAttribute("href");
    const id = /classes\/([0-9a-f-]{36})/.exec(href!)![1];
    await page.goto(`/classes/${id}/settings`);
    await closeTour(page);
    await expect(page.getByTestId("late-choice").getByRole("radio", { name: "Take points off late work" })).toBeChecked();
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

  test("27. is asked to create a class first", async ({ page }) => {
    for (const [url, kind] of [
      ["/reviews/new", "practice"],
      ["/question-bank/new", "skill"],
    ]) {
      await page.goto(url);
      await expect(page).toHaveURL(`/classes?choose=${kind}`);
      await expect(page.getByRole("status")).toContainText("Choose a class first");
      await expect(page.getByText("You don’t have any classes yet.", { exact: false })).toBeVisible();
      await expect(page.getByRole("link", { name: "New class" })).toHaveAttribute("href", "/classes/new");
    }
  });
});
