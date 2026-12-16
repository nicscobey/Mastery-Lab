// Writes the lab room's textures for the web from the original Poly Haven
// scans in scripts/labs/source/titration/textures (not served).
//   node scripts/labs/encode-textures.mjs
// Each map gets the smaller of WebP and JPEG (mozjpeg) at quality 92, but
// only if its pixels stay within 1/255 on average of the original (checked
// here); otherwise the original is copied as it is. Normal maps shrink most
// as WebP; the counter's speckle normal map is noise and stays as it was.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "../..");
const from = path.join(root, "scripts/labs/source/titration/textures");
const to = path.join(root, "public/labs/titration/textures");
const MAX_MEAN_ERROR = 1;

async function meanError(original, encoded) {
  // Both read the same way (sharp gives RGB for grayscale too).
  const a = await sharp(original).removeAlpha().raw().toBuffer();
  const raw = await sharp(encoded).removeAlpha().raw().toBuffer();
  if (raw.length !== a.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Math.abs(a[i] - raw[i]);
  return sum / a.length;
}

fs.mkdirSync(to, { recursive: true });
for (const f of fs.readdirSync(to)) fs.rmSync(path.join(to, f));
let before = 0;
let after = 0;
for (const file of fs.readdirSync(from).filter((f) => f.endsWith(".jpg")).sort()) {
  const src = fs.readFileSync(path.join(from, file));
  const meta = await sharp(src).metadata();
  const candidates = [
    { ext: "jpg", data: await (meta.channels === 1 ? sharp(src).toColourspace("b-w") : sharp(src)).jpeg({ quality: 92, mozjpeg: true, chromaSubsampling: meta.chromaSubsampling ?? "4:2:0" }).toBuffer() },
  ];
  // WebP is RGB only: grayscale maps stay JPEG.
  if (meta.channels === 3) candidates.push({ ext: "webp", data: await sharp(src).webp({ quality: 92, effort: 6, smartSubsample: true }).toBuffer() });
  let best = { ext: "jpg", data: src, error: 0 };
  for (const c of candidates) {
    const error = await meanError(src, c.data);
    if (error <= MAX_MEAN_ERROR && c.data.length < best.data.length * 0.9) best = { ...c, error };
  }
  const name = file.replace(/\.jpg$/, `.${best.ext}`);
  fs.writeFileSync(path.join(to, name), best.data);
  before += src.length;
  after += best.data.length;
  console.log(`${name.padEnd(34)} ${(src.length / 1024).toFixed(0).padStart(5)} KB -> ${(best.data.length / 1024).toFixed(0).padStart(5)} KB  (mean error ${best.error.toFixed(2)}/255)`);
}
console.log(`total ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB`);
