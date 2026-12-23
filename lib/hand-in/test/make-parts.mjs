// The middle of each photo in fixtures/, at the size the sharpness check looks
// at (1280 px on the long side): fixtures/<name>.part.gz, 480 × 480 gray bytes,
// for sharpness.test.ts. Rerun when a photo is added or changed:
//   node lib/hand-in/test/make-parts.mjs
// (blurry-desk and sharp-desk are drawn like make-fixtures.mjs's photos: a page
// of writing on a keyboard that's in focus, the page blurry or not.)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const browser = await chromium.launch();
const page = await browser.newPage();
for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.jpg'))) {
  const gray = await page.evaluate(async (b64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
    const scale = 1280 / Math.max(bitmap.width, bitmap.height);
    const [w, h] = [Math.round(bitmap.width * scale), Math.round(bitmap.height * scale)];
    const ctx = new OffscreenCanvas(w, h).getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, w, h);
    const px = ctx.getImageData((w - 480) >> 1, (h - 480) >> 1, 480, 480).data;
    let s = '';
    for (let i = 0; i < px.length; i += 4) s += String.fromCharCode(Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]));
    return btoa(s);
  }, fs.readFileSync(path.join(dir, name)).toString('base64'));
  fs.writeFileSync(path.join(dir, name.replace('.jpg', '.part.gz')), zlib.gzipSync(Buffer.from(gray, 'base64'), { level: 9 }));
}
await browser.close();
