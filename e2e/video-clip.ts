import { readFileSync } from "node:fs";
import path from "node:path";
import type { BrowserContext, Page } from "@playwright/test";

// The 14-second test clip (e2e/fixtures/clip.webm), served at a made-up
// https address so nothing leaves this computer.
const CLIP = readFileSync(path.join(__dirname, "fixtures", "clip.webm"));

/** Serves the clip at https://media.example.org/…, with byte ranges so the player can seek. */
export async function serveClip(ctx: BrowserContext | Page) {
  await ctx.route("https://media.example.org/**", async (route) => {
    const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers()["range"] ?? "");
    const total = CLIP.length;
    if (!range) {
      await route.fulfill({ status: 200, body: CLIP, headers: { "content-type": "video/webm", "accept-ranges": "bytes" } });
      return;
    }
    const from = Number(range[1]);
    const to = range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
    await route.fulfill({
      status: 206,
      body: CLIP.subarray(from, to + 1),
      headers: {
        "content-type": "video/webm",
        "accept-ranges": "bytes",
        "content-range": `bytes ${from}-${to}/${total}`,
      },
    });
  });
}

/** The player's current time in whole seconds (from "0:04 / 0:14"). */
export const seconds = async (page: Page) => {
  const text = (await page.getByTestId("video-time").textContent()) ?? "";
  const m = /(\d+):(\d\d)/.exec(text);
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
};
