// Photographs Salty's portrait in each mood, without goggles, for practice
// (public/practice/salty-<mood>.webp). Development only.
//
//   STEMWISE_DIST_DIR=.next-salty npx next dev -p 3001 -H 127.0.0.1
//   node scripts/salty-portraits.mjs http://127.0.0.1:3001 e2e/.auth/teacher.json [mood …]
//
// The second argument is a signed-in browser state for that address (any
// local teacher). Each picture is a strip of three 480 px squares from one
// held pose: as he is, eyes shut (a blink), and mid-word (talking). The page
// (app/ui/salty-face.tsx) lays them over each other.
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import sharp from "sharp";

const base = process.argv[2] ?? "http://127.0.0.1:3001";
const state = process.argv[3] ?? "e2e/.auth/teacher.json";
const MOODS = ["happy", "confident", "excited", "focused", "worried", "thinking"];
const moods = process.argv.length > 4 ? process.argv.slice(4) : MOODS;
const FRAMES = [
  { blink: 0, voice: 0 },
  { blink: 1, voice: 0 },
  { blink: 0, voice: 1 },
];
const SIZE = 480;

await mkdir("public/practice", { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu"] });
const context = await browser.newContext({ storageState: state, viewport: { width: 560, height: 560 }, deviceScaleFactor: 1 });
const page = await context.newPage();
for (const mood of moods) {
  await page.goto(`${base}/dev-salty?mood=${mood}`, { waitUntil: "load", timeout: 180_000 });
  if (!page.url().includes("/dev-salty")) throw new Error(`Not signed in: landed on ${page.url()}`);
  // Counted in drawn frames, not seconds, so a busy computer gets the same
  // picture: the face settles into its mood within about 25 frames.
  await page.waitForFunction(() => window.holdSalty && document.querySelector("canvas"), null, { timeout: 180_000 });
  const urls = await page.evaluate(async (frames) => {
    const draw = async (n) => {
      for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r));
    };
    const canvas = document.querySelector("canvas");
    // He's there once the middle of the picture isn't blank.
    const blank = () => {
      const c = document.createElement("canvas");
      c.width = c.height = 1;
      const g = c.getContext("2d");
      g.drawImage(canvas, 280, 300, 1, 1, 0, 0, 1, 1);
      const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
      return (r > 250 && gr > 250 && b > 250) || r + gr + b < 6;
    };
    while (blank()) await draw(1);
    await draw(40);
    const out = [];
    for (const pose of frames) {
      window.holdSalty(pose);
      await draw(4);
      out.push(canvas.toDataURL("image/png"));
    }
    return out;
  }, FRAMES);
  const shots = await Promise.all(
    urls.map((u) => sharp(Buffer.from(u.split(",")[1], "base64")).extract({ left: 40, top: 40, width: SIZE, height: SIZE }).png().toBuffer()),
  );
  const out = `public/practice/salty-${mood}.webp`;
  const info = await sharp({ create: { width: SIZE * 3, height: SIZE, channels: 3, background: "#fff" } })
    .composite(shots.map((input, i) => ({ input, left: i * SIZE, top: 0 })))
    .webp({ quality: 78, effort: 6 })
    .toFile(out);
  console.log("wrote", out, `${Math.round(info.size / 1024)} KB`);
}
await browser.close();
