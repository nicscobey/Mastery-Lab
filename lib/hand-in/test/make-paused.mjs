// fixtures/paused-1.jpg: sharp-1.jpg as a hand would shake it if it paused
// partway: a third of the time still, then a slide of 24 px. And its middle,
// paused-1.part.gz, like make-parts.mjs's. Uses the Mac's own `sips` for the
// picture files:
//   node lib/hand-in/test/make-paused.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const dir = path.join(import.meta.dirname, 'fixtures');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'paused-'));
const sips = (...args) => execFileSync('sips', args, { stdio: 'ignore' });
const bmp = path.join(tmp, 'a.bmp');

/** Where a BMP's pixels are: rows padded to 4 bytes, blue, green, red. */
function open(file) {
  const b = fs.readFileSync(file);
  const [start, w, h, bytes] = [b.readUInt32LE(10), b.readInt32LE(18), b.readInt32LE(22), b.readUInt16LE(28) / 8];
  return { b, start, w, h: Math.abs(h), down: h < 0, bytes, row: Math.ceil((w * bytes) / 4) * 4 };
}

sips('-s', 'format', 'bmp', path.join(dir, 'sharp-1.jpg'), '--out', bmp);
const p = open(bmp);
const from = Buffer.from(p.b);
const steps = Array.from({ length: 25 }, (_, i) => ({ dx: Math.round(i * Math.cos(0.4)), dy: Math.round(i * Math.sin(0.4)), part: i === 0 ? 0.3 + 0.7 / 25 : 0.7 / 25 }));
for (let y = 0; y < p.h; y += 1) for (let x = 0; x < p.w; x += 1) for (let c = 0; c < 3; c += 1) {
  let sum = 0;
  for (const { dx, dy, part } of steps) sum += part * from[p.start + Math.min(p.h - 1, y + dy) * p.row + Math.min(p.w - 1, x + dx) * p.bytes + c];
  p.b[p.start + y * p.row + x * p.bytes + c] = Math.round(sum);
}
fs.writeFileSync(bmp, p.b);
const jpg = path.join(dir, 'paused-1.jpg');
sips('-s', 'format', 'jpeg', '-s', 'formatOptions', '85', bmp, '--out', jpg);

sips('-Z', '1280', '-s', 'format', 'bmp', jpg, '--out', bmp);
const s = open(bmp);
const part = new Uint8Array(480 * 480);
for (let y = 0; y < 480; y += 1) for (let x = 0; x < 480; x += 1) {
  const line = ((s.h - 480) >> 1) + y;
  const i = s.start + (s.down ? line : s.h - 1 - line) * s.row + (((s.w - 480) >> 1) + x) * s.bytes;
  part[y * 480 + x] = Math.round(0.299 * s.b[i + 2] + 0.587 * s.b[i + 1] + 0.114 * s.b[i]);
}
fs.writeFileSync(path.join(dir, 'paused-1.part.gz'), zlib.gzipSync(part, { level: 9 }));
fs.rmSync(tmp, { recursive: true });
