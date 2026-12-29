import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { seedObserverSchool, type ObserverSchool } from "./observer-seed";
import { seed } from "./seed-data";

// Observers (docs/observers-design.md): an admin adds the school office, the
// office invites, the person joins with the code and sees one student at a
// time, and the office helps them back in, changes who they follow, and adds
// many from a list.

test.describe.configure({ mode: "serial" });

let f: ObserverSchool;
let code = "";
const mail = (who: string) => `${who}-${f.tag}@mail.test`;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(90_000);
  f = await seedObserverSchool(`o86-${browserName}`);
});

async function signIn(page: Page, email: string, password = seed.password) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
}
const alert = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text });
const strip = (page: Page) => page.getByTestId("student-strip").filter({ visible: true });
const home = (page: Page) => page.getByTestId("observer-home").filter({ visible: true });
const person = (page: Page, name: string) => page.getByTestId("office-observer").filter({ hasText: name });
/** Pictures to look at by hand: OBSERVER_SHOTS=folder. */
async function shot(page: Page, name: string) {
  const dir = process.env.OBSERVER_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${test.info().project.name}-${name}.png`), fullPage: true });
}
/** Nothing runs off the side on a phone; then back to a computer. */
async function onPhone(page: Page, name: string) {
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await shot(page, `${name}-phone`);
  await page.setViewportSize({ width: 1280, height: 800 });
}

test("1. an admin adds office staff and how to reach the office; nobody else can", async ({ page }) => {
  await signIn(page, f.office.email);
  await page.goto("/observers");
  await expect(page).not.toHaveURL(/observers/);

  await signIn(page, f.admin.email);
  await page.goto("/admin/office");
  // The whole address: Safari once went to "…/office, /admin/school/office", which isn't a page.
  await expect.poll(() => new URL(page.url()).pathname).toBe("/admin/school/office");
  const office = page.getByTestId("admin-school-office");
  await office.getByLabel("Add office staff").fill("not an email");
  await office.getByRole("button", { name: "Add", exact: true }).click();
  await expect(alert(page, "Enter their school email address")).toBeVisible();
  await office.getByLabel("Add office staff").fill(f.office.email);
  await office.getByRole("button", { name: "Add", exact: true }).click();
  await expect(office.getByRole("list", { name: "Office staff" })).toContainText("Pat Office");
  await office.getByLabel("Office phone").fill("555-0100");
  await office.getByLabel("Office email").fill("office@lakeside.test");
  await office.getByRole("button", { name: "Save" }).click();
  await expect(office.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await shot(page, "admin");
  await onPhone(page, "admin");
  // The letter to observers has the school's name.
  await page.goto("/admin/school/look");
  await page.getByTestId("school-look").getByLabel("School name").fill("Lakeside High School");
  await page.getByRole("button", { name: /^Save/ }).click();
  await expect(page).toHaveURL(/\/admin\/school$/);
});

test("2. the office sees one page, and invites someone to follow two students", async ({ page }) => {
  await signIn(page, f.office.email);
  await expect(page).toHaveURL(/\/observers$/);
  await expect(page.getByRole("heading", { level: 1, name: "Observers" })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Main" }).last();
  await expect(nav.getByRole("link")).toHaveText(["Observers"]);
  // The office can't open a student's work.
  await page.goto(`/family/${f.student.id}`);
  await expect(page.getByRole("heading", { name: "This page could not be found" })).toBeVisible();

  await page.goto("/observers");
  await page.getByRole("link", { name: "Invite an observer" }).click();
  const form = page.getByTestId("invite-observer");
  await form.getByRole("button", { name: "Make the invitation" }).click();
  await expect(alert(page, "Choose at least one student")).toBeVisible();
  // By school email, since every run has a Kim; Enter picks.
  const find = form.getByRole("combobox", { name: "Which students?" });
  await find.fill(f.student.email);
  await expect(form.getByRole("option")).toHaveCount(1);
  await find.press("Enter");
  await find.fill(f.leo.email);
  await form.getByRole("option", { name: /Leo Park/ }).click();
  await expect(form.getByRole("list", { name: "Picked" })).toContainText("Kim Park");
  await form.getByLabel("Observer’s name").fill("Dana Park");
  await form.getByLabel("Email", { exact: false }).last().fill(mail("dana"));
  // Who they are decides what they see, so it's never guessed.
  await form.getByRole("button", { name: "Make the invitation" }).click();
  await expect(alert(page, "Choose who they are to Kim and Leo.")).toBeVisible();
  await form.getByRole("group", { name: "Who are they to Kim and Leo?" }).getByRole("radio", { name: /Parent or guardian/ }).check();
  await shot(page, "invite");
  await onPhone(page, "invite");
  await form.getByRole("button", { name: "Make the invitation" }).click();

  const ready = page.getByTestId("invitation-ready");
  await expect(ready.getByRole("heading", { name: "Ready for Dana Park" })).toBeVisible();
  code = (await ready.getByTestId("invite-code").innerText()).replace(/\s/g, "");
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  await expect(ready.getByTestId("invite-message")).toContainText(`Open this link to join: ${new URL(page.url()).origin}/join/${code}`);
  await shot(page, "invited");
  await onPhone(page, "invited");

  // The letter: only the printer shows it.
  await page.evaluate(() => {
    window.print = () => document.body.setAttribute("data-printed", "yes");
  });
  await ready.getByRole("button", { name: "Print the letter" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "yes");
  await expect(page.getByTestId("letter")).toBeHidden();
  await page.emulateMedia({ media: "print" });
  const letter = page.getByTestId("letter");
  await expect(letter).toBeVisible();
  await expect(letter).toContainText("Lakeside High School");
  await expect(letter).toContainText("Dear Dana Park,");
  await expect(letter).toContainText(`${code.slice(0, 4)} ${code.slice(4)}`);
  await expect(letter).toContainText("555-0100 or office@lakeside.test");
  await expect(ready).toBeHidden();
  await shot(page, "letter");
  await page.emulateMedia({ media: "screen" });

  await page.getByRole("link", { name: "Back to observers" }).click();
  await expect(person(page, mail("dana"))).toContainText("Waiting");
});

test("3. they type the code, make an account, and land on one student", async ({ page }) => {
  await page.goto("/login");
  await shot(page, "login");
  await page.getByText("I can’t get in").click();
  await expect(page.getByTestId("office-box")).toContainText("555-0100");
  // Google and Microsoft show only once they're set up.
  await expect(page.getByRole("button", { name: /Google|Microsoft|school account/ })).toHaveCount(0);
  await page.getByRole("link", { name: "I have an invitation code" }).click();
  await page.getByLabel("Invitation code").fill("K7MP");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(alert(page, "Codes have 8 letters and numbers")).toBeVisible();
  await page.getByLabel("Invitation code").fill(`${code.slice(0, 4).toLowerCase()} ${code.slice(4)}`);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(new RegExp(`/join/${code}$`));

  const card = page.getByTestId("join-welcome");
  await expect(card.getByRole("heading", { level: 1, name: "Welcome, Dana Park" })).toBeVisible();
  await expect(card).toContainText("Kim and Leo");
  await expect(card.getByLabel("Email")).toHaveValue(mail("dana"));
  const create = card.getByRole("button", { name: "Create account" });
  await card.getByLabel("Password", { exact: true }).fill("short");
  await expect(card).toContainText("A little longer: at least 10 characters.");
  await create.click();
  await expect(alert(page, "at least 10 characters")).toBeVisible();
  await expect(card.getByLabel("Email")).toHaveValue(mail("dana"));
  await card.getByLabel("Password", { exact: true }).fill(seed.password);
  await shot(page, "join");
  await onPhone(page, "join");
  await create.click();

  await expect(page.getByTestId("joined")).toContainText("Kim and Leo");
  await onPhone(page, "joined");
  await page.getByRole("link", { name: "See Kim and Leo" }).click();
  await expect(home(page).getByRole("heading", { level: 1 })).toHaveText("Kim Park");
  await closeTour(page);

  // The invitation is used up.
  await page.context().clearCookies();
  await page.goto(`/join/${code}`);
  await expect(page.getByTestId("join-problem")).toContainText("already used");
});

test("4. Home: one student at a time, plain who it is, and how to change", async ({ page }) => {
  await signIn(page, mail("dana"));
  await expect(home(page).getByRole("heading", { level: 1 })).toHaveText("Kim Park");
  const on = strip(page).getByRole("link", { name: /Kim Park/ });
  await expect(on).toHaveAttribute("aria-current", "true");
  await expect(on).toContainText("Viewing now");
  await expect(strip(page).getByRole("link", { name: /Leo Park/ })).toContainText("Nothing missing");
  await expect(home(page).getByTestId("needs-a-look")).toContainText("Balancing worksheet");
  await expect(home(page).getByTestId("needs-a-look")).toContainText("Missing");
  await expect(home(page).getByTestId("family-classes")).toContainText("Ms. Rivera");
  await expect(home(page).getByTestId("coming-up")).toContainText("Moles practice");
  await expect(home(page).getByTestId("coming-up")).toContainText("Started");
  const nav = page.getByRole("navigation", { name: "Main" }).last();
  await expect(nav.getByRole("link")).toHaveText(["Home", "Classes"]);
  await shot(page, "home");
  await onPhone(page, "home");

  // Dismissed: off the list, still missing in the strip, and it can come back.
  await home(page).getByRole("button", { name: /Dismiss.*Balancing worksheet/ }).click();
  await expect(home(page).getByTestId("needs-a-look")).toContainText("Nothing else needs a look.");
  await home(page).getByText("Dismissed (1)").click();
  await home(page).getByRole("button", { name: "Put Balancing worksheet back" }).click();
  await expect(home(page).getByTestId("dismissed-looks")).toHaveCount(0);

  // The other one: the whole page changes, and stays theirs.
  await strip(page).getByRole("link", { name: /Leo Park/ }).click();
  await expect(home(page).getByRole("heading", { level: 1 })).toHaveText("Leo Park");
  await expect(strip(page).getByRole("link", { name: /Kim Park/ })).toContainText("1 missing");
  await expect(home(page).getByTestId("needs-a-look")).toContainText("Nothing is missing for Leo");
  await page.goto("/");
  await expect(home(page).getByRole("heading", { level: 1 })).toHaveText("Leo Park");

  // The strip stays while scrolling.
  await page.setViewportSize({ width: 1280, height: 360 });
  await page.mouse.move(700, 300);
  await page.mouse.wheel(0, 2000);
  await expect(strip(page)).toBeInViewport({ ratio: 0.99 });
  await page.setViewportSize({ width: 1280, height: 800 });

  // The menu's Classes, and changing student there, keep to the same page.
  await nav.getByRole("link", { name: "Classes" }).click();
  await expect(page).toHaveURL(new RegExp(`/family/${f.leo.id}/classes$`));
  await strip(page).getByRole("link", { name: /Kim Park/ }).click();
  await expect(page).toHaveURL(new RegExp(`/family/${f.student.id}/classes$`));
  await expect(page.getByRole("heading", { level: 1, name: "Kim’s classes" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Classes" })).toHaveAttribute("aria-current", "page");
  await onPhone(page, "classes");
  for (const [p, text] of [["grades", "Every class"], ["skills", "Counting moles"], ["coming-up", "Moles practice"], ["news", "No class news yet."]] as const) {
    await page.goto(`/family/${f.student.id}/${p}`);
    await expect(page.getByTestId("observed-page").filter({ visible: true })).toContainText(text);
    await expect(strip(page).getByRole("link", { name: /Leo Park/ })).toHaveAttribute("href", `/family/${f.leo.id}/${p}`);
    expect(await page.locator("body").innerText()).not.toMatch(/master/i);
    await onPhone(page, p);
  }
  // Inside a class: whose it is, and the way back.
  await page.goto(`/family/${f.student.id}/classes/${f.courseId}`);
  await expect(strip(page).getByRole("link", { name: /Kim Park/ })).toContainText("Viewing now");
  await expect(page.getByTestId("way-back").filter({ visible: true })).toHaveText(/^← /);
  await shot(page, "class");
  await onPhone(page, "class");
  // The addresses from before.
  await page.goto(`/family/${f.student.id}?tab=skills`);
  await expect(page).toHaveURL(new RegExp(`/family/${f.student.id}/skills$`));
});

test("5. the student and their teacher see who follows; a stranger sees nothing", async ({ page }) => {
  await signIn(page, f.student.email);
  await page.goto("/profile");
  const who = page.getByTestId("family-access");
  await expect(who).toBeVisible();
  await expect(who).toContainText("Dana Park");
  await expect(who).toContainText("The school office adds and removes people.");
  await expect(who.getByRole("button")).toHaveCount(0);
  await shot(page, "profile");
  await onPhone(page, "profile");

  await signIn(page, f.teacherEmail);
  await page.goto(`/classes/${f.courseId}/students/${f.student.id}`);
  const panel = page.getByTestId("student-family");
  await expect(panel).toContainText("Dana Park");
  await expect(panel).toContainText(mail("dana"));
  await expect(panel.getByRole("button", { name: "Copy email" })).toBeVisible();
  await shot(page, "teacher");
  await onPhone(page, "teacher");

  // An admin's page about the student says it too, and invites with them picked.
  await signIn(page, f.admin.email);
  await page.goto(`/admin/people/${f.student.id}`);
  await expect(page.getByTestId("person-observers")).toContainText("Dana Park");
  await page.getByRole("link", { name: "Invite an observer" }).click();
  await expect(page.getByRole("list", { name: "Picked" })).toContainText("Kim Park");

  await signIn(page, f.stranger.email);
  for (const p of ["", "/classes", "/grades", "/skills", "/coming-up", "/news", `/classes/${f.courseId}`]) {
    await page.goto(`/family/${f.student.id}${p}`);
    await expect(page.getByRole("heading", { name: "This page could not be found" })).toBeVisible();
  }
  await page.goto("/observers");
  await expect(page).not.toHaveURL(/observers/);
});

test("6. can't get in: the office makes a sign-in link, once, and they choose a new password", async ({ page }) => {
  await signIn(page, f.office.email);
  await page.getByRole("searchbox", { name: "Search observers or students" }).fill(mail("dana"));
  await expect(person(page, "Dana Park")).toHaveCount(1);
  await person(page, "Dana Park").getByRole("button", { name: "Open Dana Park" }).click();
  // The link is on the clipboard only, which a test can't read in every browser: catch it.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => document.body.setAttribute("data-copied", t) } });
  });
  await person(page, "Dana Park").getByRole("button", { name: "Make a sign-in link" }).click();
  await person(page, "Dana Park").getByTestId("copy-sign-in-link").click();
  await expect(page.locator("body")).toHaveAttribute("data-copied", /\/sign-in-link\//);
  const link = (await page.locator("body").getAttribute("data-copied"))!;
  await shot(page, "office-open");
  await onPhone(page, "office-open");

  await page.context().clearCookies();
  await page.goto(link);
  await page.reload(); // Looking doesn't use it up.
  await shot(page, "sign-in-link");
  await page.getByRole("button", { name: "Sign in as Dana Park" }).click();
  await expect(page).toHaveURL(/\/new-password$/);
  await page.getByLabel("New password", { exact: true }).fill("a much newer password");
  await onPhone(page, "new-password");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(home(page)).toBeVisible();

  await page.context().clearCookies();
  await page.goto(link);
  await expect(page.getByTestId("sign-in-link-dead")).toContainText("Each link works once");
  await signIn(page, mail("dana"), "a much newer password");
  await expect(home(page)).toBeVisible();
});

test("7. the office takes a student off, puts them back, and takes both off", async ({ page }) => {
  await signIn(page, f.office.email);
  const dana = person(page, mail("dana"));
  await dana.getByRole("button", { name: "Open Dana Park" }).click();
  const who = dana.getByRole("combobox", { name: "Who Dana Park is to Leo Park" });
  await expect(who).toHaveValue("guardian");
  await who.selectOption({ label: "Tutor or someone else" });
  await expect(page.getByText("Saved. Dana Park is Leo Park’s tutor, or someone else.")).toBeVisible();
  await dana.getByRole("button", { name: "Remove Leo Park from Dana Park" }).click();
  await expect(page.getByText("Dana Park can’t see Leo Park anymore.")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(dana.getByRole("button", { name: "Remove Leo Park from Dana Park" })).toBeVisible();
  await expect(who).toHaveValue("tutor");
  await dana.getByRole("button", { name: "Remove Leo Park from Dana Park" }).click();
  await expect(dana.getByRole("button", { name: "Remove Leo Park from Dana Park" })).toHaveCount(0);

  await signIn(page, mail("dana"), "a much newer password");
  await expect(home(page).getByRole("heading", { level: 1 })).toHaveText("Kim Park");
  await expect(strip(page)).toHaveCount(0); // One student: nothing to choose.
  await page.goto(`/family/${f.leo.id}`);
  await expect(page.getByRole("heading", { name: "This page could not be found" })).toBeVisible();

  await signIn(page, f.office.email);
  await dana.getByRole("button", { name: "Open Dana Park" }).click();
  await dana.getByRole("button", { name: "Remove Kim Park from Dana Park" }).click();
  await expect(dana).toContainText("No students. They can still sign in, and see nothing.");
  await signIn(page, mail("dana"), "a much newer password");
  await expect(home(page)).toContainText("No students yet");
  await expect(home(page)).toContainText("555-0100");
  await shot(page, "no-students");
  await onPhone(page, "no-students");
});

test("8. many from a list: checked, fixed, made; one is used by an account that's there already", async ({ page }) => {
  await signIn(page, f.office.email);
  await page.getByRole("link", { name: "Add many from a list" }).click();
  await expect(page.getByRole("button", { name: "Choose the file" })).toBeVisible();
  await page.getByLabel("Choose the list").setInputFiles({ name: "list.csv", mimeType: "text/csv", buffer: Buffer.from("Color,Size\nred,3\n") });
  await expect(alert(page, "headings")).toBeVisible();
  const slip = f.leo.email.replace("@stemwise", "x@stemwise");
  const csv = [
    "Student email,Observer name,Observer email,Relationship",
    `${f.student.email},Rob Hall,${mail("rob")},`,
    `${f.leo.email},Rob Hall,${mail("rob")},`,
    `${slip},Luis Ruiz,${mail("luis")},Father`,
    `brand.new.student-${f.tag}@elsewhere.test,Sara Marsh,${mail("sara")},Aunt`,
    `${f.leo.email},Dana Park,${mail("dana")},Parent`,
  ].join("\n");
  await page.getByLabel("Choose the list").setInputFiles({ name: "fall-observers.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  const check = page.getByTestId("import-check");
  await expect(check.getByTestId("line-to-fix")).toHaveCount(2);
  await shot(page, "import-check");
  await onPhone(page, "import-check");
  await expect(check.getByRole("button", { name: /^Make/ })).toBeDisabled();
  await check.getByRole("button", { name: "Use Leo Park" }).click();
  await check.getByRole("button", { name: "Line 5: keep, they haven’t signed in yet" }).click();
  await check.getByRole("button", { name: "Line 5: Tutor or someone else" }).click();
  await expect(check.getByTestId("import-fix")).toContainText("All lines are ready.");
  await expect(check.getByRole("button", { name: "Make 3 invitations" })).toBeDisabled();
  await expect(check.getByTestId("import-relation")).toContainText("1 observer has no answer in the list.");
  await shot(page, "import-relation");
  await check.getByTestId("import-relation").getByRole("radio", { name: /Parent or guardian/ }).check();
  await check.getByRole("button", { name: "Make 3 invitations" }).click();
  const ready = page.getByTestId("import-ready");
  await expect(ready).toContainText("3 invitations are ready");
  await expect(ready).toContainText("1 observer already had an account");
  await shot(page, "import-ready");
  await onPhone(page, "import-ready");
  const saved = page.waitForEvent("download");
  await ready.getByRole("button", { name: "Download the list" }).click();
  const file = await saved;
  expect(file.suggestedFilename()).toBe("observer-invitations.csv");
  const text = await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
  const robs = /\/join\/([A-Z0-9]{8})/.exec(text.split("\n").find((l) => l.includes("Rob Hall"))!)![1];

  // Dana follows Leo again, with nothing to do; Rob's invitation is used from Dana's account.
  await signIn(page, mail("dana"), "a much newer password");
  await expect(home(page).getByRole("heading", { level: 1 })).toHaveText("Leo Park");
  await page.goto(`/join/${robs}`);
  await expect(page.getByTestId("join-signed-in")).toContainText("Dana Park");
  await shot(page, "join-signed-in");
  await page.getByRole("button", { name: "Add them to this account" }).click();
  await expect(page.getByTestId("joined")).toContainText("Kim and Leo");

  // The office sees that it was a different address, and says it's fine.
  await signIn(page, f.office.email);
  const dana = person(page, mail("dana"));
  await expect(dana).toContainText("Joined with a different email");
  await page.getByRole("button", { name: /^Needs a fix/ }).click();
  await shot(page, "office");
  await onPhone(page, "office");
  await dana.getByRole("button", { name: "Open Dana Park" }).click();
  await dana.getByRole("button", { name: "It’s the right person" }).click();
  await expect(dana).toHaveCount(0);
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(dana).toContainText("Joined");

  // An invitation taken off the list stops working.
  await person(page, mail("luis")).getByRole("button", { name: "Open Luis Ruiz" }).click();
  await person(page, mail("luis")).getByRole("button", { name: "Take off the list" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Take off the list" }).click();
  await expect(person(page, mail("luis"))).toHaveCount(0);
});
