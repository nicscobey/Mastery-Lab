import { expect, test, type Page } from "@playwright/test";
import { authFile } from "./seed-data";

// Profile > Test alerts, every way it can go: each one leaves something to
// press or do. The browser's notifications are stood in for: `answers` are
// what it says each time it's asked.
test.use({ storageState: authFile("teacher") });

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const WINDOWS = MAC.replace("Macintosh; Intel Mac OS X 10_15_7", "Windows NT 10.0; Win64; x64");
const CHROMEBOOK = MAC.replace("Macintosh; Intel Mac OS X 10_15_7", "X11; CrOS x86_64 14541.0.0");

type Sent = { title: string; tag?: string; renotify?: boolean };
type Stand = { sent: Sent[]; closed: number; fail: "" | "throws" | "error"; permission: NotificationPermission };

async function open(page: Page, { agent = MAC, permission = "granted", answers = [], wait = 0 }: { agent?: string; permission?: NotificationPermission; answers?: NotificationPermission[]; wait?: number }) {
  await page.addInitScript(
    ({ agent, permission, answers, wait }) => {
      const stand: Stand = { sent: [], closed: 0, fail: "", permission };
      Object.defineProperty(navigator, "userAgent", { get: () => agent });
      Object.defineProperty(navigator, "maxTouchPoints", { get: () => 0 });
      class Stood {
        static get permission() {
          return stand.permission;
        }
        static async requestPermission() {
          await new Promise((r) => setTimeout(r, wait));
          stand.permission = answers.shift() ?? stand.permission;
          return stand.permission;
        }
        onclick: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(title: string, options?: Omit<Sent, "title">) {
          if (stand.fail === "throws") throw new TypeError("Illegal constructor");
          stand.sent.push({ title, tag: options?.tag, renotify: options?.renotify });
          if (stand.fail === "error") setTimeout(() => this.onerror?.(), 50);
        }
        close() {
          stand.closed += 1;
        }
      }
      Object.assign(window, { Notification: Stood, __stand: stand });
    },
    { agent, permission, answers, wait },
  );
  await page.goto("/profile");
  return page.getByTestId("test-alerts-settings");
}
const stand = (page: Page) => page.evaluate(() => (window as unknown as { __stand: Stand }).__stand);
const change = (page: Page, to: Partial<Stand>) => page.evaluate((to) => void Object.assign((window as unknown as { __stand: Stand }).__stand, to), to);

test("1. No shows this computer's steps and Send a test alert again, as often as it takes; each one pops up", async ({ page }) => {
  const box = await open(page, {});
  await box.getByRole("button", { name: "Send a test alert" }).click();
  await expect(box).toContainText("We sent a test alert. Did you see it?");
  await box.getByRole("button", { name: "No", exact: true }).click();
  const help = box.getByTestId("alerts-help");
  await expect(help).toContainText("Open System Settings → Notifications, choose Google Chrome");
  await expect(help).toContainText("Focus");
  await expect(help).not.toContainText("Windows");
  const again = box.getByRole("button", { name: "Send a test alert again" });
  // Right under the help.
  const [above, below] = [(await help.boundingBox())!, (await again.boundingBox())!];
  expect(below.y - (above.y + above.height)).toBeLessThan(24);

  await again.click();
  await expect(box.getByText("We sent another test alert. Did you see it?")).toBeFocused();
  await expect(help).toHaveCount(0);
  // The first is gone and the second doesn't share its tag, or Chrome would swap them without a sound.
  const { sent, closed } = await stand(page);
  expect(sent).toHaveLength(2);
  expect(closed).toBe(1);
  expect(sent.every((n) => !n.tag || n.renotify)).toBe(true);

  await box.getByRole("button", { name: "No", exact: true }).click();
  await expect(again).toBeVisible();
  await expect(box).toContainText("The live view shows who needs a look without alerts");
  await box.getByRole("button", { name: "Not now" }).click();
  await expect(box.getByRole("button", { name: "Send a test alert" })).toBeVisible();

  await box.getByRole("button", { name: "Send a test alert" }).click();
  await box.getByRole("button", { name: "Yes" }).click();
  await expect(box).toContainText("Test alerts are on in this browser.");
  await expect(box.getByRole("button", { name: "Send a test alert" })).toBeVisible();
});

test("2. on Windows, its own steps; on a computer it can't tell, both", async ({ page, context }) => {
  for (const [agent, mac, windows] of [[WINDOWS, false, true], [CHROMEBOOK, true, true]] as const) {
    const tab = agent === WINDOWS ? page : await context.newPage();
    const box = await open(tab, { agent });
    await box.getByRole("button", { name: "Send a test alert" }).click();
    await box.getByRole("button", { name: "No", exact: true }).click();
    const help = box.getByTestId("alerts-help");
    await expect(help.getByText("Control Center")).toHaveCount(mac ? 1 : 0);
    await expect(help.getByText("Do not disturb")).toHaveCount(windows ? 1 : 0);
    await expect(box.getByRole("button", { name: "Send a test alert again" })).toBeVisible();
  }
});

test("3. never asked: the question closed, then blocked, still blocked, then allowed", async ({ page }) => {
  const box = await open(page, { permission: "default", answers: ["default", "denied", "denied", "granted"], wait: 600 });
  await box.getByRole("button", { name: "Turn on test alerts" }).click();
  await expect(box).toContainText("The browser’s question closed without an answer.");
  await box.getByRole("button", { name: "Try again" }).click();
  await expect(box).toContainText("Alerts are blocked for this site.");
  await expect(box.getByTestId("alerts-steps")).toContainText("Reload this page.");
  await box.getByRole("button", { name: "Try again" }).click();
  await expect(box).toContainText("Alerts are still blocked for this site.");
  await box.getByRole("button", { name: "Try again" }).click();
  await expect(box).toContainText("We sent a test alert. Did you see it?");
  expect((await stand(page)).sent).toHaveLength(1);
});

test("4. an alert the browser or computer won't show says so", async ({ page }) => {
  const box = await open(page, {});
  await change(page, { fail: "error" });
  await box.getByRole("button", { name: "Send a test alert" }).click();
  await expect(box.getByTestId("alerts-help")).toBeVisible();
  await change(page, { fail: "" });
  await box.getByRole("button", { name: "Send a test alert again" }).click();
  await expect(box).toContainText("We sent another test alert.");
  await expect(box.getByTestId("alerts-help")).toHaveCount(0);
  await box.getByRole("button", { name: "Yes" }).click();

  // Turned off in the browser since the page opened.
  await change(page, { permission: "denied" });
  await box.getByRole("button", { name: "Send a test alert" }).click();
  await expect(box).toContainText("Alerts are blocked for this site.");
  await expect(box.getByRole("button", { name: "Try again" })).toBeVisible();

  await change(page, { permission: "granted", fail: "throws" });
  await box.getByRole("button", { name: "Try again" }).click();
  await expect(box).toContainText("This browser can’t show desktop alerts.");
});
