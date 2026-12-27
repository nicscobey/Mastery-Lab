import { expect, test, type Browser, type Page } from "@playwright/test";
import { seedFamily, type Family } from "./family-seed";
import { closeTour } from "./helpers";
import { seed } from "./seed-data";

// Admin › People (docs/admin-pages-design.md): an admin finds anyone in the
// school, sees why they can't sign in, and turns sign-in off and on. Turning
// it off, or signing someone out everywhere, ends the sign-in they already
// have, on their very next page.

test.describe.configure({ mode: "serial" });

let f: Family;
let tag = "";
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(90_000);
  f = await seedFamily(`p86-${browserName}`, true);
  tag = f.courseName.replace("Chemistry ", "");
});

async function submitSignIn(page: Page, email: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
}
async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await submitSignIn(page, email);
  await expect(page).not.toHaveURL(/\/login/);
}
/** Kim on another computer, already signed in. */
async function another(browser: Browser, email: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email);
  return page;
}
async function openPerson(page: Page, name: string) {
  await page.goto("/admin");
  await page.getByRole("searchbox", { name: "Find a person" }).fill(tag);
  await expect(page.getByTestId("people-count")).toHaveText(/ matches$/);
  await page.getByTestId("people").getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}
const pick = async (page: Page, item: string) => {
  await page.getByLabel(/^More for /).click();
  await page.getByRole("button", { name: item }).click();
};

test("1. finds people by name, email, class or student, and by kind", async ({ page }) => {
  await signIn(page, f.admin.email);
  await closeTour(page);
  await page.goto("/admin");
  const people = page.getByTestId("people");
  const search = page.getByRole("searchbox", { name: "Find a person" });
  // The class's name: its student and its teacher.
  await search.fill(f.courseName);
  await expect(page.getByTestId("people-count")).toHaveText("2 matches");
  await expect(people).toContainText("1 class, 1 student");
  await expect(people).toContainText(f.student.email);
  await page.getByRole("button", { name: "Students", exact: true }).click();
  await expect(page.getByTestId("people-count")).toHaveText("1 match");
  // A match under another kind is offered.
  await search.fill(f.parent.email);
  await page.getByRole("button", { name: "Search everyone" }).click();
  await expect(people).toContainText("Jordan Park");
  await page.getByRole("button", { name: "Observers", exact: true }).click();
  await search.fill(`${f.parent.email} `);
  await expect(people).toContainText("Follows Kim Park");
  // In the address, once the list has caught up: a reload keeps it.
  await expect(page).toHaveURL((url) => url.searchParams.get("kind") === "observer" && url.searchParams.get("q") === f.parent.email);
  await page.reload();
  await expect(search).toHaveValue(f.parent.email);
  await expect(page.getByTestId("people-count")).toHaveText("1 match");
  await search.fill("nobody at all");
  await expect(page.getByTestId("no-one")).toContainText("No one matches “nobody at all”");
  await page.getByRole("button", { name: "Show everyone" }).click();
  await expect(search).toHaveValue("");
  await expect(people).toBeVisible();
});

test("2. turning off sign-in ends it everywhere, and back on lets them in", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const kim = await another(browser, f.student.email);
  await signIn(page, f.admin.email);
  await openPerson(page, "Kim Park");
  // The way back starts over; the browser's Back keeps the search.
  await page.goBack();
  await expect(page.getByRole("searchbox", { name: "Find a person" })).toHaveValue(tag);
  await expect(page.getByTestId("people-count")).toHaveText(/ matches$/);
  await page.getByTestId("people").getByRole("link", { name: "Kim Park" }).click();
  await page.getByRole("link", { name: "← People" }).click();
  await expect(page.getByRole("searchbox", { name: "Find a person" })).toHaveValue("");
  await expect(page.getByTestId("people-count")).toHaveText(/ people$/);
  await openPerson(page, "Kim Park");
  await expect(page.getByTestId("sign-in-status")).toContainText("Kim can sign in.");
  await expect(page.getByTestId("admin-person")).toContainText("Admins don’t see them here.");
  await pick(page, "Turn off sign-in");
  const ask = page.getByTestId("turn-off");
  await expect(ask).toContainText("Jordan Park, who follows Kim, can still see Kim’s grades.");
  await ask.getByRole("button", { name: "Turn off sign-in" }).click();
  await expect(page.getByTestId("sign-in-status")).toContainText("Kim’s sign-in is off.");
  await expect(page.getByTestId("admin-changes")).toContainText("Sign-in turned off");
  await expect(page.getByTestId("toast")).toContainText("Kim’s sign-in is off.");

  // The computer Kim is already signed in on, then a new try.
  await kim.goto("/");
  await expect(kim).toHaveURL(/\/login\?ended=1$/);
  await expect(kim.getByText("You’ve been signed out")).toBeVisible();
  await submitSignIn(kim, f.student.email);
  await expect(kim.getByRole("alert").filter({ hasText: "Your sign-in is turned off. Ask the school office." })).toBeVisible();
  // Jordan is not affected.
  const jordan = await another(browser, f.parent.email);
  await expect(jordan.getByTestId("observer-home")).toContainText("Kim Park");

  await page.getByRole("button", { name: "Turn it back on" }).click();
  await expect(page.getByTestId("sign-in-status")).toContainText("Kim can sign in.");
  await submitSignIn(kim, f.student.email);
  await expect(kim).not.toHaveURL(/\/login/);
  await kim.context().close();
  await jordan.context().close();
});

test("3. signing out everywhere, a new name and a new email", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const kim = await another(browser, f.student.email);
  // Kim's page asks for news just after the sign-out: only the next page Kim opens ends the sign-in, and says why.
  let signedOut = () => {};
  const until = new Promise<void>((done) => (signedOut = done));
  await kim.route("**/api/news?*", async (route) => {
    await until;
    await route.continue();
  });
  const news = kim.waitForRequest("**/api/news?*");
  await kim.reload();
  await news;
  await signIn(page, f.admin.email);
  await openPerson(page, "Kim Park");
  await pick(page, "Sign out everywhere");
  await page.getByTestId("confirm-yes").click();
  await expect(page.getByTestId("admin-changes")).toContainText("Signed out everywhere");
  signedOut();
  await kim.waitForTimeout(1_000);
  await kim.goto("/profile");
  await expect(kim).toHaveURL(/\/login\?ended=1$/);
  // Sign-ins are timed to the second: one made in the same second is ended with the others.
  await page.waitForTimeout(1_100);

  await pick(page, "Change name");
  await page.getByLabel("Name", { exact: true }).fill("Kimberly Park");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kimberly Park");
  await pick(page, "Change email");
  const box = page.getByLabel("Email", { exact: true });
  await box.fill(f.parent.email);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Another account already uses that email." })).toBeVisible();
  const email = `new-${f.student.email}`;
  await box.fill(email);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("signing-in")).toContainText(email);
  await expect(page.getByTestId("admin-changes")).toContainText("Name changed from Kim Park to Kimberly Park");

  // The new email, the same password.
  await submitSignIn(kim, email);
  await expect(kim).not.toHaveURL(/\/login/);
  await kim.goto("/profile");
  await expect(kim.getByLabel("Your name")).toHaveValue("Kimberly Park");
  await kim.context().close();
});

test("4. a teacher's page: admin on and off, and the warning before turning off sign-in", async ({ page, browser }) => {
  test.setTimeout(60_000);
  await signIn(page, f.admin.email);
  await openPerson(page, "Ms. Rivera");
  await pick(page, "Turn off sign-in");
  await expect(page.getByTestId("turn-off")).toContainText("Ms. Rivera still has 1 class, with 1 student.");
  await page.getByTestId("turn-off").getByRole("button", { name: "Turn off anyway" }).click();
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("sign-in-status")).toContainText("Ms. Rivera can sign in.");
  // Sign-ins are timed to the second: one made in the same second as the turning off is ended with the others.
  await page.waitForTimeout(1_100);

  const box = page.getByRole("checkbox", { name: /is an admin/ });
  await box.click();
  await page.getByTestId("confirm-yes").click();
  await expect(box).toBeChecked();
  const teacher = await another(browser, f.teacherEmail);
  await teacher.goto("/admin");
  await expect(teacher.getByTestId("admin-page")).toBeVisible();
  await box.click();
  await page.getByTestId("confirm-yes").click();
  await expect(box).not.toBeChecked();
  await teacher.goto("/admin");
  await expect(teacher).not.toHaveURL(/\/admin/);
  // Someone else's page can't be opened, or the sign-out page used to sign anyone out.
  await teacher.goto(`/admin/people/${f.student.id}`);
  await expect(teacher).not.toHaveURL(/\/admin/);
  await teacher.goto("/auth/signed-out");
  await expect(teacher).not.toHaveURL(/\/login/);
  await teacher.context().close();
});

test("5. removing an observer asks first, and shows under changes", async ({ page }) => {
  await signIn(page, f.admin.email);
  await openPerson(page, "Kimberly Park");
  await page.getByRole("button", { name: "Remove Jordan Park" }).click();
  await page.getByTestId("confirm-yes").click();
  await expect(page.getByTestId("admin-person")).toContainText("No one follows Kimberly.");
  await expect(page.getByTestId("admin-changes")).toContainText("Observer removed: Jordan Park");
});
