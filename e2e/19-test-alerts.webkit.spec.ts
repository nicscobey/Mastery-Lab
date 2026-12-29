import { expect, test } from "@playwright/test";
import { authFile } from "./seed-data";

// Test alerts in Safari (WebKit). With no prompt to show, as in Safari with
// "Allow websites to ask for permission to send notifications" off, WebKit
// answers "denied" at once and leaves Notification.permission at "default".
// "Turn on test alerts" used to end in nothing visible; it must end in a
// message with Safari's steps. No stub: this is WebKit's own answer.
test.use({ storageState: authFile("teacher") });

test("Safari answers without asking: the click ends in Safari's steps, and Try again asks again", async ({ page }) => {
  await page.goto("/profile");
  const box = page.getByTestId("test-alerts-settings");
  await expect(box).toHaveAttribute("data-alerts", "ask");
  await box.getByRole("button", { name: "Turn on test alerts" }).click();

  const problem = box.getByTestId("alerts-problem");
  await expect(problem).toContainText("Your browser answered without asking you, so alerts are still off.");
  const steps = box.getByTestId("alerts-steps");
  await expect(steps).toHaveAttribute("data-browser", "safari");
  await expect(steps.getByTestId("alerts-private")).toHaveText(
    "Private windows can’t show alerts. If this is a Private window, open a normal window and sign in there.",
  );
  await expect(steps).toContainText("Safari → Settings…");
  await expect(steps).toContainText("Allow websites to ask for permission to send notifications");
  await expect(steps).toContainText("System Settings → Notifications → Safari");
  expect(await page.evaluate(() => Notification.permission)).toBe("default");

  await box.getByRole("button", { name: "Try again" }).click();
  await expect(problem).toContainText("again answered without asking you");
});

test("allowed (Safari's prompt answered Allow, faked: WebKit ignores granted permissions): the test alert, then Safari's Mac settings", async ({ page }) => {
  await page.addInitScript(() => {
    let permission: NotificationPermission = "default";
    const sent: string[] = [];
    class FakeNotification {
      static get permission() {
        return permission;
      }
      static requestPermission() {
        return new Promise<NotificationPermission>((resolve) =>
          setTimeout(() => {
            permission = "granted";
            resolve(permission);
          }, 800),
        );
      }
      onclick: (() => void) | null = null;
      constructor(title: string) {
        sent.push(title);
      }
      close() {}
    }
    Object.assign(window, { Notification: FakeNotification, __sent: sent });
  });
  await page.goto("/profile");
  const box = page.getByTestId("test-alerts-settings");
  await box.getByRole("button", { name: "Turn on test alerts" }).click();
  await expect(box.getByTestId("alerts-did-you-see")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __sent: string[] }).__sent)).toEqual(["STEMwise test alert"]);
  await box.getByRole("button", { name: "No" }).click();
  await expect(box.getByTestId("alerts-help")).toContainText("Open System Settings → Notifications, choose Safari");
});
