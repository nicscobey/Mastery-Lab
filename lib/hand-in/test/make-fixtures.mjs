// Makes the sharpness fixtures: "photos" of handwritten work on paper,
// drawn in a real browser (Chromium, through Playwright), then blurred,
// shaken or darkened the way phone photos go wrong. For each it saves:
//   fixtures/<name>.jpg  the photo, as a camera would give it (1200 × 1600);
//   fixtures/<name>.pgm.gz  the small grayscale copy the check measures, made
//                        the way the app makes it (decode, shrink to 640 px
//                        on the long side, gray).
// The handwriting is a system handwriting font (macOS: Bradley Hand,
// Noteworthy, Marker Felt), with ruled paper, uneven light, a slight tilt
// and sensor noise. Rerun only to change the set:
//   node lib/hand-in/test/make-fixtures.mjs
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
fs.mkdirSync(out, { recursive: true });

// name: what's wrong with it. blur: Gaussian blur (px at 1200 wide).
// shake: motion blur length (px). light: exposure (1 = normal).
const SET = [
  { name: 'sharp-1', font: 'Bradley Hand', blur: 0, shake: 0, light: 1, tilt: -1.2, seed: 1 },
  { name: 'sharp-2', font: 'Noteworthy', blur: 0, shake: 0, light: 0.85, tilt: 1.5, seed: 2 },
  { name: 'sharp-3', font: 'Marker Felt', blur: 0, shake: 0, light: 0.95, tilt: 0.4, seed: 3, shadow: true },
  { name: 'sharp-4', font: 'Bradley Hand', blur: 0.8, shake: 0, light: 0.9, tilt: 2.2, seed: 4 },
  { name: 'dim-1', font: 'Noteworthy', blur: 0, shake: 0, light: 0.55, tilt: -0.8, seed: 5 },
  { name: 'soft-1', font: 'Bradley Hand', blur: 1.8, shake: 0, light: 1, tilt: 0.6, seed: 6 },
  { name: 'blurry-1', font: 'Noteworthy', blur: 3, shake: 0, light: 1, tilt: -1.5, seed: 7 },
  { name: 'blurry-2', font: 'Bradley Hand', blur: 5, shake: 0, light: 0.9, tilt: 1, seed: 8 },
  { name: 'shaky-1', font: 'Marker Felt', blur: 0, shake: 14, light: 0.95, tilt: 0.3, seed: 9 },
  { name: 'dark-1', font: 'Bradley Hand', blur: 0, shake: 0, light: 0.22, tilt: 1.1, seed: 10 },
  { name: 'dark-2', font: 'Noteworthy', blur: 1, shake: 0, light: 0.32, tilt: -0.6, seed: 11 },
];

const LINES = [
  ['Problem 3', 'n = m / M', 'n = 4.00 g / 18.02 g/mol', 'n = 0.222 mol H2O', '2 H2 + O2 → 2 H2O', 'ratio 2 : 1 : 2', 'Answer: 0.222 mol'],
  ['Lab 4: Density', 'mass = 27.4 g', 'V = 34.6 mL − 24.5 mL = 10.1 mL', 'd = m / V = 2.71 g/mL', 'aluminum? (2.70 g/mL)', '% error = 0.4%', 'Conclusion: Al'],
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const f of SET) {
  const { jpg, pgm } = await page.evaluate(
    async ({ f, lines, analysis }) => {
      const W = 1200;
      const H = 1600;
      let seed = f.seed * 9301 + 49297;
      const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);

      // The paper, as it is.
      const paper = new OffscreenCanvas(W, H);
      const p = paper.getContext('2d');
      p.fillStyle = '#5b5148';
      p.fillRect(0, 0, W, H);
      p.save();
      p.translate(W / 2, H / 2);
      p.rotate((f.tilt * Math.PI) / 180);
      p.fillStyle = '#f6f3ea';
      p.fillRect(-520, -720, 1040, 1440);
      p.strokeStyle = 'rgba(80,120,200,0.35)';
      p.lineWidth = 2;
      for (let y = -600; y < 700; y += 64) {
        p.beginPath();
        p.moveTo(-520, y);
        p.lineTo(520, y);
        p.stroke();
      }
      p.strokeStyle = 'rgba(210,70,70,0.4)';
      p.beginPath();
      p.moveTo(-420, -720);
      p.lineTo(-420, 720);
      p.stroke();
      p.fillStyle = '#1d2a55';
      const text = lines[f.seed % 2];
      text.forEach((line, i) => {
        p.font = `${36 + Math.round(rand() * 6)}px "${f.font}", cursive`;
        p.fillText(line, -390 + rand() * 20, -560 + i * 128 + rand() * 6);
        if (i % 2 === 1) {
          p.font = `30px "${f.font}", cursive`;
          p.fillText('= ' + (rand() * 10).toFixed(2), 120, -496 + i * 128);
        }
      });
      p.restore();

      // The camera: blur, shake, exposure, uneven light and noise.
      const shot = new OffscreenCanvas(W, H);
      const s = shot.getContext('2d');
      s.filter = `blur(${f.blur}px) brightness(${f.light})`;
      if (f.shake > 0) {
        const steps = 12;
        s.globalAlpha = 1 / steps;
        for (let i = 0; i < steps; i += 1) s.drawImage(paper, (i / (steps - 1) - 0.5) * f.shake, (i / (steps - 1) - 0.5) * f.shake * 0.4);
        s.globalAlpha = 1;
      } else {
        s.drawImage(paper, 0, 0);
      }
      s.filter = 'none';
      const light = s.createRadialGradient(W * 0.35, H * 0.3, 100, W / 2, H / 2, H * 0.8);
      light.addColorStop(0, 'rgba(255,255,255,0)');
      light.addColorStop(1, `rgba(0,0,0,${f.shadow ? 0.45 : 0.18})`);
      s.fillStyle = light;
      s.fillRect(0, 0, W, H);
      const img = s.getImageData(0, 0, W, H);
      for (let i = 0; i < img.data.length; i += 4) {
        const n = (rand() - 0.5) * 10 * (1.4 - f.light * 0.4);
        img.data[i] += n;
        img.data[i + 1] += n;
        img.data[i + 2] += n;
      }
      s.putImageData(img, 0, 0);
      const blob = await shot.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
      const jpgBytes = new Uint8Array(await blob.arrayBuffer());

      // What the app measures: decode, shrink, gray.
      const bitmap = await createImageBitmap(blob);
      const scale = Math.min(1, analysis / Math.max(bitmap.width, bitmap.height));
      const w = Math.round(bitmap.width * scale);
      const h = Math.round(bitmap.height * scale);
      const small = new OffscreenCanvas(w, h);
      const c = small.getContext('2d');
      c.imageSmoothingQuality = 'high';
      c.drawImage(bitmap, 0, 0, w, h);
      const px = c.getImageData(0, 0, w, h).data;
      const gray = new Uint8Array(w * h);
      for (let i = 0, j = 0; j < gray.length; i += 4, j += 1) gray[j] = Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
      const header = new TextEncoder().encode(`P5\n${w} ${h}\n255\n`);
      const pgmBytes = new Uint8Array(header.length + gray.length);
      pgmBytes.set(header);
      pgmBytes.set(gray, header.length);
      const b64 = (u8) => {
        let s = '';
        for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
        return btoa(s);
      };
      return { jpg: b64(jpgBytes), pgm: b64(pgmBytes) };
    },
    { f, lines: LINES, analysis: 640 },
  );
  fs.writeFileSync(path.join(out, `${f.name}.jpg`), Buffer.from(jpg, 'base64'));
  fs.writeFileSync(path.join(out, `${f.name}.pgm.gz`), zlib.gzipSync(Buffer.from(pgm, 'base64'), { level: 9 }));
  console.log(f.name);
}
await browser.close();
