// Photographs Salty's portrait in each mood, without goggles, for practice
// (public/practice/salty-<mood>.webp). Development only.
//
//   STEMWISE_DIST_DIR=.next-salty npx next dev -p 3001 -H 127.0.0.1
//   node scripts/salty-portraits.mjs http://127.0.0.1:3001 e2e/.auth/teacher.json
//
// The second argument is a signed-in browser state for that address (any
// local teacher). Pictures are 192 px squares, about 3 KB each.
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import sharp from "sharp";

const base = process.argv[2] ?? "http://127.0.0.1:3001";
const state = process.argv[3] ?? "e2e/.auth/teacher.json";
const MOODS = ["happy", "confident", "excited", "focused", "worried", "thinking"];

await mkdir("public/practice", { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu"] });
const context = await browser.newContext({ storageState: state, viewport: { width: 320, height: 320 }, deviceScaleFactor: 1 });
const page = await context.newPage();
for (const mood of MOODS) {
  await page.goto(`${base}/dev-salty?mood=${mood}`, { waitUntil: "networkidle", timeout: 180_000 });
  if (!page.url().includes("/dev-salty")) throw new Error(`Not signed in: landed on ${page.url()}`);
  // Let the model, fur and lighting load and the face settle into the mood.
  await page.waitForTimeout(9000);
  const out = `public/practice/salty-${mood}.webp`;
  const png = await page.locator('[data-testid="salty-slot"]').screenshot();
  await sharp(png).webp({ quality: 82 }).toFile(out);
  console.log("wrote", out);
}
await browser.close();
