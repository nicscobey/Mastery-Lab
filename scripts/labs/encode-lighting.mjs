// Writes the lab room's lighting for the web as a gain map, from the original
// Poly Haven .hdr in scripts/labs/source/titration (not served):
//   node scripts/labs/encode-lighting.mjs
// A gain map is an ordinary picture (room.webp), a picture of how much
// brighter each part really is (room-gain.webp) and the numbers to combine
// them (room.json); the lab decodes it on the graphics card (drei's
// Environment). 1.6 MB of .hdr becomes about 0.1 MB. The encoder needs
// WebGL, so it runs in headless Chromium (Playwright).
import { chromium } from "@playwright/test";
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "../..");
const nm = path.join(root, "node_modules");
const hdrPath = path.join(root, "scripts/labs/source/titration/empty_play_room_1k.hdr");
const outDir = path.join(root, "public/labs/titration/lighting");
const Q = 92;
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage();
const map = {
  three: "/nm/three/build/three.module.js",
  "three/": "/nm/three/",
  "@monogrid/gainmap-js": "/nm/@monogrid/gainmap-js/dist/decode.js",
  "@monogrid/gainmap-js/libultrahdr": "/nm/@monogrid/gainmap-js/dist/libultrahdr.js",
  "@monogrid/gainmap-js/encode": "/nm/@monogrid/gainmap-js/dist/encode.js",
};
await page.route("http://enc.local/**", async (route) => {
  const u = new URL(route.request().url());
  if (u.pathname === "/") return route.fulfill({ contentType: "text/html", body: `<script type="importmap">${JSON.stringify({ imports: map })}</script><body></body>` });
  if (u.pathname === "/env.hdr") return route.fulfill({ contentType: "application/octet-stream", body: fs.readFileSync(hdrPath) });
  const f = path.join(nm, decodeURIComponent(u.pathname.replace(/^\/nm\//, "")));
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: "" });
  route.fulfill({ contentType: f.endsWith(".wasm") ? "application/wasm" : "text/javascript", body: fs.readFileSync(f) });
});
await page.goto("http://enc.local/");
const out = await page.evaluate(async () => {
  const THREE = await import("three");
  const { HDRLoader } = await import("three/examples/jsm/loaders/HDRLoader.js");
  const { encode, findTextureMinMax } = await import("@monogrid/gainmap-js/encode");
  const image = await new HDRLoader().setDataType(THREE.FloatType).loadAsync("/env.hdr");
  const textureMax = findTextureMinMax(image);
  const renderer = new THREE.WebGLRenderer();
  const r = encode({ image, renderer, maxContentBoost: Math.max(...textureMax) });
  const w = image.image.width, h = image.image.height;
  return { w, h, max: textureMax, meta: r.getMetadata(), sdr: Array.from(r.sdr.toArray()), gain: Array.from(r.gainMap.toArray()) };
});
const raw = (arr) => sharp(Buffer.from(Uint8ClampedArray.from(arr)), { raw: { width: out.w, height: out.h, channels: 4 } }).removeAlpha();
fs.mkdirSync(outDir, { recursive: true });
await raw(out.sdr).webp({ quality: Q, effort: 6 }).toFile(`${outDir}/room.webp`);
await raw(out.gain).webp({ quality: Q, effort: 6 }).toFile(`${outDir}/room-gain.webp`);
fs.writeFileSync(`${outDir}/room.json`, JSON.stringify(out.meta));
console.log(out.w, out.h, "max", out.max, JSON.stringify(out.meta));
for (const f of ["room.webp", "room-gain.webp", "room.json"]) console.log(f, fs.statSync(`${outDir}/${f}`).size);
await browser.close();
