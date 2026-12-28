import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { attempts, box, endSignIn, saveUrl, signInAgain, start } from "./lab-saves";
import { authFile } from "./seed-data";

// Lessons and quizzes on the live site (docs/review/live-site-fixes-10.md): a
// lesson that can't save says so, a student signed out signs in on the same
// page, and the smaller things found with them. The titration lab's part is
// 38-lab-saves, on the Mac only.

test.use({
  channel: "chromium",
  // Back shows a kept page, as it does in a student's own browser (Playwright turns that off).
  launchOptions: { ignoreDefaultArgs: ["--disable-back-forward-cache"] },
});
test.setTimeout(120_000);

test("4. a lesson that can't save asks before leaving, and signed out, it asks to sign in", async ({ page }) => {
  const c = await start(page, "lesson");
  await page.goto(`/labs/lesson-mole-ratios?assignment=${c.lesson}`);
  // Starting is saved at once; here that save can't get through.
  await page.route(saveUrl, (r) => r.abort());
  await page.getByTestId("lesson-start").click();
  const player = page.getByTestId("lesson-player");
  const leave = player.getByRole("button", { name: "Leave the lesson" });
  await expect(player.locator("#saved")).toHaveText("Not saved yet. Trying again.");
  await leave.click();
  const unsaved = page.getByTestId("lesson-unsaved");
  await expect(unsaved).toContainText("Your latest work isn’t saved yet.");
  await unsaved.getByRole("button", { name: "Stay" }).click();
  await expect(unsaved).toHaveCount(0);

  // The next try finds them signed out.
  await endSignIn(page, c);
  await page.unroute(saveUrl);
  await expect(box(page)).toBeVisible({ timeout: 20_000 });
  await expect(player.locator("#saved")).toHaveText("Not saved: you’ve been signed out.");
  await signInAgain(page);
  await expect(player.locator("#saved")).toHaveText("");
  await leave.click();
  await expect(page).toHaveURL(new RegExp(`/labs/lesson-mole-ratios\\?assignment=${c.lesson}`));
});

test("4b. signed out at a lesson's six questions: an answer asks them to sign in, and then goes through", async ({ page }) => {
  const c = await start(page, "six");
  await page.goto(`/labs/lesson-mole-ratios/lab?mode=guided&assignment=${c.lesson}&new=1`);
  const stage = page.getByTestId("lesson-player").locator("#stage");
  await expect(stage).toContainText("Question 1 of 6");
  await page.waitForLoadState("networkidle");
  await endSignIn(page, c);
  for (const input of await stage.locator("input").all()) await input.fill("97");
  await stage.locator("button.main").first().click();
  await expect(box(page)).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/labs\/lesson-mole-ratios\/lab/);
  await signInAgain(page);
  await expect(stage).toContainText("Question 1 of 6");
  await stage.locator("button.main").first().click();
  await expect(stage.locator(".next")).toBeVisible();
});

/**
 * The app as Vercel serves it: a page may be kept by the browser (here the
 * test server says "no-store"), so Back can show the copy from before.
 */
async function likeVercel(baseURL: string) {
  const to = new URL(baseURL);
  const server = createServer((req, res) => {
    const out = request({ host: to.hostname, port: to.port, path: req.url, method: req.method, headers: req.headers }, (r) => {
      const page = r.headers["content-type"]?.startsWith("text/html");
      res.writeHead(r.statusCode ?? 502, { ...r.headers, ...(page ? { "cache-control": "public, max-age=0, must-revalidate" } : {}) });
      r.pipe(res);
    });
    out.on("error", () => res.destroy());
    req.pipe(out);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}

test("5. leaving a lesson partway: its page says where they are, not “Start the lesson”", async ({ page, baseURL }) => {
  const c = await start(page, "partway");
  const site = await likeVercel(baseURL!);
  try {
    await page.goto(`${site.url}/labs/lesson-mole-ratios?assignment=${c.lesson}`);
    const panel = page.getByTestId("lesson-start-panel");
    await page.getByTestId("lesson-start").click();
    const leave = page.getByTestId("lesson-player").getByRole("button", { name: "Leave the lesson" });
    await expect(leave).toBeVisible();
    await expect.poll(() => attempts(c.lesson)).toEqual(["in_progress"]);
    await leave.click();
    await expect(panel).toContainText("Your work is saved.");
    await expect(page.getByTestId("lesson-resume")).toBeVisible();
  } finally {
    site.close();
  }
});

test("6. answering a quiz question doesn't move what's below it", async ({ page }) => {
  const c = await start(page, "quiz");
  await page.goto(`/tests/${c.periodQuizId}`);
  await page.getByRole("main").getByTestId("start-test").click();
  const questions = page.getByRole("main").getByTestId("test-question");
  await expect(questions).toHaveCount(4);
  // From the first question's top: checking an answer may scroll the page.
  const tops = () => questions.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top - els[0].getBoundingClientRect().top)));
  const before = await tops();
  await expect(page.getByRole("button", { name: "Clear answer" })).toHaveCount(0);
  await questions.filter({ hasText: "Which unit" }).locator("label", { hasText: "mol/L" }).getByRole("radio").check();
  await questions.filter({ hasText: "0.500 mol of NaCl" }).getByRole("textbox").first().fill("0.25");
  await expect(page.getByRole("button", { name: "Clear answer" })).toHaveCount(2);
  expect(await tops()).toEqual(before);
});

test("9. a lesson with work that hasn't saved: closing or reloading it, the browser asks first", async ({ page }) => {
  const c = await start(page, "close");
  await page.route(saveUrl, (r) => r.abort());
  await page.goto(`/labs/lesson-mole-ratios/lab?mode=guided&assignment=${c.lesson}`);
  const player = page.getByTestId("lesson-player");
  await expect(player.locator("#saved")).toHaveText("Not saved yet. Trying again.");
  // The browser asks only on a page they've used.
  await player.locator("#words").click();
  await player.locator("#gx").click();
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.type());
    void d.dismiss();
  });
  await page.reload({ timeout: 3_000 }).catch(() => {});
  expect(asked).toEqual(["beforeunload"]);
  await expect(player.locator("#saved")).toHaveText("Not saved yet. Trying again.");
  // Leave anyway has asked already: not a second time.
  await player.getByRole("button", { name: "Leave the lesson" }).click();
  await page.getByTestId("lesson-unsaved").getByRole("button", { name: "Leave anyway" }).click();
  await expect(player).toHaveCount(0);
  expect(asked).toEqual(["beforeunload"]);
});

test("10. a lesson's last explanation, signed out: it asks them to sign in, and then it's sent", async ({ page }) => {
  const c = await start(page, "explain");
  await page.goto(`/labs/lesson-mole-ratios/lab?mode=guided&assignment=${c.lesson}&new=1`);
  const stage = page.getByTestId("lesson-player").locator("#stage");
  for (let q = 1; q <= 6; q += 1) {
    await expect(stage).toContainText(`Question ${q} of 6`);
    for (const input of await stage.locator("input").all()) await input.fill("97");
    await stage.locator("button.main").first().click();
    await expect(async () => {
      if (await stage.locator(".next").count()) await stage.locator(".next").click({ timeout: 2_000 });
      if (q < 6) await expect(stage).toContainText(`Question ${q + 1} of 6`, { timeout: 2_000 });
      else await expect(stage.locator("textarea")).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
  }
  await stage.locator("textarea").fill("Kai divided by the number that goes with the one he wanted.");
  await endSignIn(page, c);
  await stage.getByRole("button", { name: "Compare my answer" }).click();
  await expect(box(page)).toBeVisible({ timeout: 20_000 });
  await signInAgain(page);
  await expect(stage.getByText("One good answer")).toBeVisible({ timeout: 20_000 });
  await expect(stage.locator(".unsent")).toHaveCount(0);
});

test.describe("a lesson in a short window", () => {
  test.use({ storageState: authFile("teacher"), viewport: { width: 1200, height: 705 } });

  test("8. the button that goes on is never half under the voice bar", async ({ page }) => {
    await page.goto("/labs/lesson-balancing-equations/lab?mode=guided&preview=1");
    const player = page.getByTestId("lesson-player");
    const stage = player.locator("#stage");
    // "Four steps", then the first practice: their questions are the tallest.
    const seen: string[] = [];
    for (const part of [4, 5]) {
      await player.locator(`.steps [data-go="${part}"]`).click();
      // Answers nearly everything wrong: a question ends after a few presses of Check.
      for (let n = 0; n < 26; n += 1) {
        await page.waitForTimeout(60);
        if (await stage.locator(".next").count()) {
          await page.waitForTimeout(400);
          seen.push(
            await stage.evaluate((s) => {
              const next = s.querySelector<HTMLElement>(".next")!;
              const under = Math.round(next.getBoundingClientRect().bottom - s.getBoundingClientRect().bottom);
              const said = `${s.querySelector("h2")?.textContent}: ${next.textContent}${under > 0 ? `, ${under} px under the bar` : ""}`;
              next.click();
              return said;
            }),
          );
          continue;
        }
        for (const input of await stage.locator("input:visible:enabled").all()) await input.fill("97", { timeout: 300 }).catch(() => {});
        const main = stage.locator("button.main:visible:enabled");
        const any = stage.locator("button:visible:enabled").filter({ hasNotText: /^(Hint|I know this already.*)$/ });
        const count = await any.count();
        if (count) await ((await main.count()) && n % 3 !== 1 ? main.first() : any.nth(n % count)).click({ timeout: 300 }).catch(() => {});
      }
    }
    expect(seen.filter((x) => x.includes("under the bar"))).toEqual([]);
    expect(seen.length).toBeGreaterThan(3);
  });
});
