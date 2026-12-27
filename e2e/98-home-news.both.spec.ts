import { expect, test, type Page } from "@playwright/test";
import { seedFamily, type Family } from "./family-seed";
import { seedGraderClass, type GraderClass } from "./grader-seed";
import { acceptConfirm, closeTour } from "./helpers";
import { seed } from "./seed-data";

// Home, class news and the News list (docs/home-news-design.md): a teacher
// posts to a period, its students and their observers see it, and the News
// list tells each person what's new.

test.describe.configure({ mode: "serial" });

let g: GraderClass;
let f: Family;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(180_000);
  g = await seedGraderClass({ students: 3, pages: 1, label: `n98-${browserName}` });
  f = await seedFamily(`n98f-${browserName}`, true);
});

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
}

const POST = "Bring goggles on Friday";
const menuNews = (page: Page) => page.locator("aside").getByRole("button", { name: /^News/ });
// A page you left stays, unseen, behind the one you see.
const postDone = (page: Page) => page.getByTestId("post-done").filter({ visible: true });
const postSave = (page: Page) => page.getByTestId("post-save").filter({ visible: true });
const newsList = (page: Page) => page.getByTestId("news-list").filter({ visible: true });
const posts = (page: Page, title: string) => page.getByTestId("class-post").filter({ hasText: title, visible: true });
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), page.url()).toBeLessThanOrEqual(0);

test("1. a teacher writes a post: what's missing is said, a draft can wait, and it's posted to the period", async ({ page }) => {
  await signIn(page, g.teacherEmail);
  await page.getByRole("link", { name: "Post class news" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New class news" })).toBeVisible();
  const form = page.getByTestId("post-form");
  // One class: its period is ticked already.
  const period = form.getByRole("checkbox", { name: /Period 4/ });
  await expect(period).toBeChecked();
  await postSave(page).click();
  await expect(form.getByRole("alert")).toHaveText("Add a title.");
  await period.uncheck();
  await postSave(page).click();
  await expect(form.getByRole("alert")).toHaveText("Choose at least one period.");
  await period.check();
  await form.getByLabel("Title").fill(POST);
  await page.getByRole("textbox", { name: "Message" }).click();
  await page.keyboard.type("We start the lab on Friday.");
  await expect(page.getByTestId("post-preview")).toContainText("We start the lab on Friday.");

  await form.getByRole("button", { name: "Save as draft" }).click();
  const done = postDone(page);
  await expect(done).toContainText("Only you can see it.");
  await done.getByRole("link", { name: "See all class news" }).click();
  await expect(page.getByTestId("posts-waiting")).toContainText("Draft");
  await posts(page, POST).getByRole("link", { name: POST, exact: true }).click();

  await expect(postSave(page)).toHaveText("Post to 3 students");
  await postSave(page).click();
  await expect(done).toContainText("Posted to Period 4");
  await done.getByRole("link", { name: "See all class news" }).click();
  await expect(page.getByTestId("posts-showing").filter({ visible: true })).toContainText(POST);
  await expect(page.getByTestId("post-seen")).toHaveCount(0);
  // The next one starts empty.
  await page.getByRole("link", { name: "Post class news" }).filter({ visible: true }).click();
  await expect(page.getByLabel("Title").filter({ visible: true })).toHaveValue("");
});

test("2. a scheduled post waits; leaving a half-written one asks first", async ({ page }) => {
  await signIn(page, g.teacherEmail);
  await page.goto("/class-news/new");
  await page.getByLabel("Title").fill("Study session");
  await page.getByRole("radio", { name: "Later" }).check();
  await page.locator("aside").getByRole("link", { name: "Home" }).click();
  await expect(page.getByTestId("confirm")).toContainText("Leave without posting?");
  await page.getByTestId("confirm-cancel").click();
  await expect(postSave(page)).toHaveText(/^Schedule for /);
  await postSave(page).click();
  await expect(postDone(page)).toContainText("Students see nothing until then.");
  await page.getByRole("link", { name: "See all class news" }).click();
  await expect(page.getByTestId("posts-waiting")).toContainText("Appears");
});

test("3. a student sees it on Home, in the class and in News, not the scheduled one; dismissing it takes it off both", async ({ page }) => {
  await signIn(page, g.students[0].email);
  const card = page.getByTestId("class-news-card");
  await expect(card).toContainText(POST);
  await expect(card).toContainText("We start the lab on Friday.");
  await expect(card).toContainText("Mr. Okafor");
  await expect(page.locator("body")).not.toContainText("Study session");
  await expect(page.locator("body")).not.toContainText(/master/i);

  await expect(menuNews(page)).toHaveAccessibleName(/^News, \d+ new$/);
  await menuNews(page).click();
  const line = newsList(page).getByRole("listitem").filter({ hasText: `Class news: ${POST}` });
  await expect(line).toContainText("New");
  await page.keyboard.press("Escape");
  await expect(newsList(page)).toHaveCount(0);
  await expect(menuNews(page)).toBeFocused();

  await page.goto(`/classes/${g.courseId}`);
  await expect(card).toContainText(POST);
  await card.getByRole("button", { name: `Dismiss ${POST}` }).click();
  await expect(card).toHaveCount(0);
  await page.goto("/");
  await expect(page.getByTestId("class-news")).toBeVisible();
  await expect(card).toHaveCount(0);
  await menuNews(page).click();
  await expect(line).toBeVisible();
  await expect(line.getByText("New", { exact: true })).toHaveCount(0);
  // It stays in All class news.
  await line.getByRole("link").click();
  await expect(page).toHaveURL(/\/class-news/);
  await expect(posts(page, POST)).toContainText("We start the lab on Friday.");
});

test("4. who has seen it: off until the teacher turns it on, then by name", async ({ page }) => {
  await signIn(page, g.teacherEmail);
  await page.goto("/class-news");
  const row = posts(page, POST);
  await expect(row).toBeVisible();
  await expect(row.getByTestId("post-seen")).toHaveCount(0);
  await page.getByRole("switch", { name: "Show who has seen each post" }).click();
  await expect(row.getByTestId("post-seen")).toHaveText("1 of 3 have seen it");
  await row.getByRole("button", { name: "Who hasn’t seen it" }).click();
  const names = row.getByTestId("post-unseen");
  await expect(names).toContainText(g.students[1].name);
  await expect(names).toContainText(g.students[2].name);
  await expect(names).not.toContainText(g.students[0].name);
  await expect(names).toContainText("Message 2 students");
  await page.reload();
  await expect(row.getByTestId("post-seen")).toBeVisible();

  // Stop showing: off students' Home, and Undo puts it back.
  await row.getByRole("button", { name: `Stop showing ${POST}` }).click();
  await expect(page.getByTestId("posts-earlier")).toContainText(POST);
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("posts-showing")).toContainText(POST);

  // A post that isn't wanted goes for good, after asking.
  await posts(page, "Study session").getByRole("link", { name: "Edit Study session" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await acceptConfirm(page, /^Delete this post\?/);
  await expect(page).toHaveURL(/\/class-news$/);
  await expect(posts(page, "Study session")).toHaveCount(0);
});

test("5. the teacher's News: one line for the hand-ins, read once opened, and a kind can be turned off", async ({ page }) => {
  await signIn(page, g.teacherEmail);
  await expect(menuNews(page)).toHaveAccessibleName("News, 1 new");
  await menuNews(page).click();
  const line = newsList(page).getByRole("listitem").filter({ hasText: "Cell diagram" });
  await expect(line).toHaveCount(1);
  await expect(line).toContainText("3 students handed in Cell diagram");
  await line.getByRole("link").click();
  await expect(page.getByTestId("grader-count")).toHaveText("1 of 3 · 3 left to grade");
  await page.goto("/");
  await expect(menuNews(page)).toHaveAccessibleName("News");

  await page.goto("/profile/news");
  await page.getByRole("checkbox", { name: "Work to grade" }).uncheck();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.goto("/");
  await expect(page.getByTestId("needs-grading")).toContainText("Cell diagram");
  await menuNews(page).click();
  await expect(newsList(page)).toContainText("You’re up to date.");
  await expect(line).toHaveCount(0);
});

test("6. Dismiss takes work off Home; See all has it, with Put back", async ({ page }) => {
  await signIn(page, g.teacherEmail);
  const item = page.getByTestId("to-grade-item").filter({ hasText: "Cell diagram" });
  await item.getByRole("button", { name: "Dismiss Cell diagram" }).click();
  await expect(item).toHaveCount(0);
  // Undo: back on the page, without a reload.
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("toast")).toContainText("Undone.");
  // Not said before the row is there.
  expect(await item.isVisible()).toBe(true);
  await item.getByRole("button", { name: "Dismiss Cell diagram" }).click();
  await expect(item).toHaveCount(0);
  await page.goto("/needs-grading");
  await item.getByRole("button", { name: "Put Cell diagram back" }).click();
  await expect(item.getByRole("button", { name: "Dismiss Cell diagram" })).toBeVisible();
  await page.goto("/");
  await expect(item).toBeVisible();
});

test("7. Mark all as read, and a student can't turn class news off", async ({ page }) => {
  await signIn(page, g.students[1].email);
  await expect(menuNews(page)).toHaveAccessibleName(/^News, \d+ new$/);
  await menuNews(page).click();
  await newsList(page).getByRole("button", { name: "Mark all as read" }).click();
  await expect(newsList(page)).toContainText("You’re up to date.");
  await page.reload();
  await expect(page.getByTestId("class-news-card")).toContainText(POST);
  await menuNews(page).click();
  await expect(newsList(page)).toContainText("You’re up to date.");
  await newsList(page).getByRole("link", { name: "News settings" }).click();
  await expect(page.getByRole("checkbox", { name: "Class news" })).toBeDisabled();
  await expect(page.getByRole("checkbox", { name: "Scores and feedback" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Due tomorrow" })).toBeEnabled();
});

test("8. an observer sees the class news of the student they follow, and no News list", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  // Before the page's scripts arrive the form takes no typing, so a title can't vanish.
  expect(await (await page.request.get("/class-news/new")).text()).toMatch(/data-testid="post-form"[^>]*><fieldset disabled=""/);
  await page.goto("/class-news/new");
  await page.getByLabel("Title").fill("Field trip forms");
  await postSave(page).click();
  await expect(postDone(page)).toContainText("Posted to Period 2");

  await signIn(page, f.parent.email);
  const card = page.getByTestId("class-news-card");
  await expect(card).toContainText("Field trip forms");
  // One student: their page is where an observer starts, so the name is at the top.
  await expect(page.getByRole("heading", { level: 1, name: "Kim Park" })).toBeVisible();
  await expect(menuNews(page)).toHaveCount(0);
  await page.getByRole("link", { name: "See all class news (1)" }).click();
  // The page is about one student, so their name is at the top and not on each post.
  await expect(page.getByRole("heading", { level: 1, name: "Class news for Kim" })).toBeVisible();
  await expect(posts(page, "Field trip forms")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await fits(page);
});

test("9. on a phone: a bell in the bar, and nothing runs off the side", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, g.students[2].email);
  const bell = page.locator("header.app-nav").getByRole("button", { name: /^News, \d+ new$/ });
  await expect(bell).toBeVisible();
  await bell.click();
  await expect(newsList(page)).toContainText(POST);
  await fits(page);
  for (const url of ["/", "/my-work", "/class-news", "/profile/news", `/classes/${g.courseId}`]) {
    await page.goto(url);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await fits(page);
  }
  await signIn(page, g.teacherEmail);
  for (const url of ["/", "/needs-grading", "/needs-attention", "/coming-up", "/class-news", "/class-news/new", "/profile/news", `/classes/${g.courseId}`]) {
    await page.goto(url);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await fits(page);
  }
});
