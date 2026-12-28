// Packs the close-up regions of the dissection table: node regions.mjs <folder of BodyParts3D .obj files> <folder of the Atlas's female .glb files>
// BodyParts3D: (c) The Database Center for Life Science, CC BY 4.0.
// BodyParts3D has no rectus abdominis, internal oblique or transversus
// abdominis. Those three are drawn here, to fit this body's own bones and
// external oblique, from their textbook attachments. They are not scans.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pack, readGlb, readObj, thin, weld } from "./pack.mjs";
import { pose } from "./pose.mjs";
import { clearOf, cloth, cut, flap, joined, outside, smoothed, whole } from "./skin.mjs";
import { FITS } from "@/lib/labs/dissection/fit";
import { REGIONS } from "@/lib/labs/dissection/regions";
const objs = process.argv[2];
const wanted = new Map();
for (const f of readdirSync(objs).filter((x) => x.endsWith(".obj"))) {
  const name = /# English name : (.*)/.exec(readFileSync(path.join(objs, f), "utf8").slice(0, 2000))?.[1]?.trim().toLowerCase();
  if (name) wanted.set(name, [...(wanted.get(name) ?? []), f]);
}
const get = (name) => {
  const files = wanted.get(name.toLowerCase());
  if (!files) throw new Error("no model called " + name);
  const v = [], f = [];
  for (const x of files) { const m = readObj(path.join(objs, x)), base = v.length / 3; for (const n of m.v) v.push(n); for (const i of m.f) f.push(i + base); }
  return weld({ v, f }, 0.01);
};
const names = (re) => [...wanted.keys()].filter((n) => re.test(n));
const join = (list) => { const v = [], f = [], g = []; for (const m of list) { const base = v.length / 3; for (const n of m.v) v.push(n); for (const i of m.f) f.push(i + base); if (m.g) for (const n of m.g) g.push(n); } return { v, f, ...(g.length ? { g } : {}) }; };
const mix = (a, b, t) => a + (b - a) * t;
const step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A curve through [x, y] points. */
const curve = (pts) => (x) => { let i = 0; while (i < pts.length - 2 && x > pts[i + 1][0]) i += 1; const [[a, p], [b, q]] = [pts[i], pts[i + 1]]; return mix(p, q, step(a, b, x)); };
/** Two more numbers a point: millimeters across the fibers (in tenths), and how much of it is tendon (0 to 1000). */
const grain = (m, fn) => ({ ...m, g: Array.from({ length: m.v.length / 3 }, (_, i) => fn(m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2])).flatMap(([a, t]) => [Math.round(Math.max(-3200, Math.min(3200, a)) * 10), Math.round(t * 1000)]) });
/** The triangles of a bone that pass, lifted a little off it: where a muscle attaches. */
function patch(m, pass, lift = 0.9, maybe = false) {
  const n = new Float32Array(m.v.length), V = (i) => [m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]];
  for (let i = 0; i < m.f.length; i += 3) {
    const [a, b, c] = [V(m.f[i]), V(m.f[i + 1]), V(m.f[i + 2])], u = b.map((x, k) => x - a[k]), w = c.map((x, k) => x - a[k]);
    const x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (let k = 0; k < 3; k += 1) for (let j = 0; j < 3; j += 1) n[m.f[i + k] * 3 + j] += x[j];
  }
  const ok = Array.from({ length: m.v.length / 3 }, (_, i) => { const l = Math.hypot(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]) || 1; for (let j = 0; j < 3; j += 1) n[i * 3 + j] /= l; return pass(...V(i), n[i * 3], n[i * 3 + 1], n[i * 3 + 2]); });
  const to = new Map(), v = [], f = [];
  for (let i = 0; i < m.f.length; i += 3) {
    if (!(ok[m.f[i]] && ok[m.f[i + 1]] && ok[m.f[i + 2]])) continue;
    for (let k = 0; k < 3; k += 1) { const j = m.f[i + k]; if (!to.has(j)) { to.set(j, v.length / 3); for (let q = 0; q < 3; q += 1) v.push(m.v[j * 3 + q] + n[j * 3 + q] * lift); } f.push(to.get(j)); }
  }
  if (!f.length && !maybe) throw new Error("an empty attachment");
  return { v, f };
}

const D = 180 / Math.PI, cell = { a: 1.5, y: 3 };
/** How far out a surface reaches, by angle and height, with holes filled and bumps smoothed. */
/** `mid`: how far forward the upright line is; `a0`, `y0`: where the grid starts. */
const reach = (m, most, passes, { mid = 90, a0 = 0, y0 = 740, NA = 90, NY = 190 } = {}) => {
  const r = new Float64Array(NA * NY);
  for (let i = 0; i < m.v.length; i += 3) {
    const [x, y, z] = [m.v[i], m.v[i + 1], m.v[i + 2]], a = Math.atan2(x, z - mid) * D, d = Math.hypot(x, z - mid);
    const k = Math.round((a - a0) / cell.a), j = Math.round((y - y0) / cell.y);
    if (k >= 0 && k < NA && j >= 0 && j < NY && d < most(a)) r[j * NA + k] = Math.max(r[j * NA + k], d);
  }
  for (let round = 0; round < 200 && r.includes(0); round += 1) { const was = r.slice(); for (let j = 0; j < NY; j += 1) for (let k = 0; k < NA; k += 1) if (!was[j * NA + k]) { let s = 0, n = 0; for (const [p, q] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const o = was[(j + p) * NA + k + q]; if (k + q >= 0 && k + q < NA && o) { s += o; n += 1; } } if (n) r[j * NA + k] = s / n; } }
  for (let round = 0; round < passes; round += 1) { const was = r.slice(); for (let j = 0; j < NY; j += 1) for (let k = 0; k < NA; k += 1) { const at = (p, q) => was[Math.max(0, Math.min(NY - 1, j + p)) * NA + Math.max(0, Math.min(NA - 1, k + q))]; r[j * NA + k] = (at(0, 0) * 4 + at(1, 0) + at(-1, 0) + at(0, 1) + at(0, -1)) / 8; } }
  return (a, y) => { const u = Math.max(0, Math.min(NA - 1.001, (a - a0) / cell.a)), w = Math.max(0, Math.min(NY - 1.001, (y - y0) / cell.y)), k = Math.floor(u), j = Math.floor(w); return mix(mix(r[j * NA + k], r[j * NA + k + 1], u - k), mix(r[(j + 1) * NA + k], r[(j + 1) * NA + k + 1], u - k), w - j); };
};
/** A sheet with a thickness. `edge(a)`: its bottom and top. `out`: how far out, and `thick`, at a place on it. */
const sheet = ({ from, to, edge, out, thick, na = 60, ny = 70, fiber, mid = 90 }) => {
  const v = [], f = [], g = [];
  for (const inner of [0, 1]) for (let j = 0; j <= ny; j += 1) for (let k = 0; k <= na; k += 1) {
    const y0 = j / ny, lo = typeof from === "function" ? from(mix(800, 1170, y0)) : from, a = mix(lo, to, k / na), [b, t] = edge(a), y = mix(b, t, y0);
    const rim = Math.min(1, Math.min(k, na - k, j, ny - j) / 2), T = thick(a, y), r = out(a, y) - (inner ? T * (0.6 + 0.4 * rim) : T * 0.4 * (1 - rim));
    v.push(Math.sin(a / D) * r, y, mid + Math.cos(a / D) * r);
    const [p, q] = fiber(a, y, inner); g.push(Math.round(p * 10), Math.round(q * 1000));
  }
  const W = na + 1, H = (ny + 1) * W, quad = (a, b, c, d) => f.push(a, b, c, a, c, d);
  for (let j = 0; j < ny; j += 1) for (let k = 0; k < na; k += 1) { const i = j * W + k; quad(i, i + 1, i + W + 1, i + W); quad(H + i, H + i + W, H + i + W + 1, H + i + 1); }
  for (let k = 0; k < na; k += 1) { quad(k, H + k, H + k + 1, k + 1); const i = ny * W + k; quad(i, i + 1, H + i + 1, H + i); }
  for (let j = 0; j < ny; j += 1) { const i = j * W; quad(i, i + W, H + i + W, H + i); quad(i + na, H + i + na, H + i + W + na, i + W + na); }
  return { v, f, g };
};

/** How much of each point of a muscle is by its origin (above 0) or its insertion (below 0): the colors on a solid muscle. */
const ends = (PARTS, id) => {
  const region = REGIONS.find((r) => r.id === id), CELL = 12, key = (a, b, c) => ((Math.floor(a / CELL) + 500) * 1000 + Math.floor(b / CELL) + 500) * 1000 + Math.floor(c / CELL) + 500;
  const far = (list) => {
    const grid = new Map(); for (const k of list) { const v = PARTS.find((p) => p.id === k).v; for (let i = 0; i < v.length; i += 3) { const c = key(v[i], v[i + 1], v[i + 2]); if (!grid.has(c)) grid.set(c, []); grid.get(c).push(v[i], v[i + 1], v[i + 2]); } }
    return (x, y, z) => { let d = 400; for (let a = -1; a <= 1; a += 1) for (let b = -1; b <= 1; b += 1) for (let c = -1; c <= 1; c += 1) { const l = grid.get(key(x + a * CELL, y + b * CELL, z + c * CELL)); if (l) for (let i = 0; i < l.length; i += 3) d = Math.min(d, (l[i] - x) ** 2 + (l[i + 1] - y) ** 2 + (l[i + 2] - z) ** 2); } return Math.sqrt(d); };
  };
  for (const l of region.layers) {
    if (!l.muscle) continue;
    const m = region.muscles.find((x) => x.id === l.muscle), ps = PARTS.filter((x) => x.id === l.part || x.id === l.full), o = far(m.origin), i = far(m.insertion), near = m.near ?? 9;
    for (const p of ps) p.e = Array.from({ length: p.v.length / 3 }, (_, k) => { const at = [p.v[k * 3], p.v[k * 3 + 1], p.v[k * 3 + 2]], a = o(...at), b = i(...at); return Math.round(1000 * (a <= b ? 1 - step(near, near + 4, a) : step(near, near + 4, b) - 1)); });
  }
};
// The body's skin, whole. Each region lifts it clear of its muscles, then cuts its own piece out of it.
let SKIN = (() => {
  const s = outside(get("skin"));
  // For a school: nothing is modeled at the groin, and a cloth lies over the hips.
  console.log("outside of the skin", s.f.length / 3);
  const t = smoothed(whole(thin(s, 80000), 2000), (x, y, z) => Math.abs(x) < 66 && y > 610 && y < 868 && z > 30, 900);
  return smoothed(t, (x, y, z) => Math.hypot(x, y - 958) < 18 && z > 100, 12);
})();
/** The arms laid on the table. Every part of an arm, from here on, is where it lies. */
const TABLE = { back: -62, front: 256 };
const POSED = pose(SKIN, { was: { arm: { at: [192, 1165, 74], tilt: 0.187, pitch: 0 }, forearm: { at: [235, 925, 92], tilt: 0.1776, pitch: 0.2154 } }, tilts: [0.187, 0.2], joints: { shoulder: [-22, 146, 4], elbow: 118, wrist: -122 }, ...TABLE });
SKIN = POSED.skin; let ARMS = POSED.arm;
const laid = (n) => (/scapula|clavicle/.test(n) ? get(n) : POSED.inside(get(n), /humerus/.test(n) ? "humerus" : /^left (radius|ulna)$/.test(n) ? "fore" : /phalanx|metacarpal|scaphoid|lunate|triquetral|pisiform|trapezi|trapezoid|capitate|hamate/.test(n) ? "hand" : null));
let WINDOWS = [];
/** Cuts a region's piece of skin: inside where every one of `sides` is above 0. */
const lift = (id, name, under, sides, near = () => true, gap = 7) => {
  const box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; under.forEach((x, i) => { const k = i % 3; box[k] = Math.min(box[k], x); box[k + 3] = Math.max(box[k + 3], x); });
  SKIN = clearOf(SKIN, under, (x, y, z) => [x, y, z].every((c, k) => c > box[k] - 30 && c < box[k + 3] + 30) && near(x, y, z), gap);
  WINDOWS.push({ id, name, sides });
};
let PIECES = {};
/** Each region's own model, and how its skin is cut, in its own millimeters: used once for each body. */
const JOBS = [];
/** Each region's own piece, and the body cut up so that what two regions share (the elbow) is a piece by itself. */
const carve = () => {
  const split = (m, sides) => { let mine = m, left = null; for (const d of sides) { const [a, b] = cut(mine, d); mine = a; left = left ? joined(left, b) : b; } return [mine, left]; };
  let all = [{ m: SKIN, of: [] }];
  for (const w of WINDOWS) {
    [PIECES[w.id]] = split(SKIN, w.sides);
    const id = w.id.split(" ")[0];
    all = all.flatMap(({ m, of }) => { const [a, b] = split(m, w.sides); return [{ m: a, of: of.includes(id) ? of : [...of, id] }, { m: b, of }].filter((p) => p.m.f.length); });
    console.log("skin of", w.id, PIECES[w.id].f.length / 3);
  }
  return all;
};

// ---------------------------------------------------------------- the belly wall
{
  // Everything here goes round an upright line inside the trunk: an angle from the front (0) to the side (90), a height, and a distance out. Drawn for the body's left (+x), mirrored for the right.
  const MID = 90;
  const eo = get("left external oblique");
  const wall = reach(eo, () => 999, 14);
  const mirror = (m) => ({ v: m.v.map((x, i) => (i % 3 ? x : -x)), f: m.f.map((_, i) => m.f[i - (i % 3) + [0, 2, 1][i % 3]]), g: m.g });
  // Measured on this body: the lowest edge of the ribs, and the top of the hip bone with the groin line down to the pubis.
  const margin = curve([[0, 1168], [10, 1140], [22, 1112], [45, 1100], [60, 1075], [70, 1050], [80, 1024], [92, 1010], [125, 1014]]);
  const crest = curve([[0, 806], [8, 808], [25, 819], [45, 850], [62, 893], [70, 913], [80, 938], [92, 953], [110, 957], [125, 953]]);
  /** Where the side muscles turn into the flat tendon in front, as an angle. */
  const seam = curve([[800, 24], [860, 40], [910, 44], [960, 38], [1050, 37], [1120, 36], [1170, 33]]);
  const S = (a) => (a / D) * 128;
  const PARTS = [];
  const add = (key, name, sys, m) => PARTS.push({ id: key, key, name, sys, ...m });

  // The one belly muscle in BodyParts3D. Its fibers run down and in; in front of the seam it is a flat tendon.
  const real = grain(thin(eo, 11000), (x, y, z) => { const a = Math.atan2(x, z - MID) * D, low = step(925, 885, y) * 34; return [S(a) * 0.62 - y * 0.78, 1 - step(-5, 7, a - seam(y) - low)]; });
  add("eo left", "External oblique", "muscle", real);
  add("io left", "Internal oblique", "muscle", sheet({ from: (y) => seam(y) + 0.5, to: 118, edge: (a) => [crest(a) + 1, margin(a) + 5], out: (a, y) => wall(a, y) - 5, thick: () => 4.5, fiber: (a, y) => [S(a) * 0.64 + y * 0.77, 1 - step(0, 7, a - seam(y))] }));
  const across = sheet({ from: 0.6, to: 118, edge: (a) => [crest(a) + 2, margin(a) + 12], out: (a, y) => wall(a, y) - 11, thick: () => 3, na: 60, ny: 44, fiber: (a, y) => [y, 1 - step(-2, 8, a - seam(y) - 3)] });
  add("ta left", "Transversus abdominis", "muscle", across);
  // Rectus: a strap each side of the middle, with bands of tendon across it.
  const bands = [1000, 1056, 1112], dip = (a, y) => Math.max(...bands.map((b) => Math.exp(-(((y - b + Math.sin(a * 0.55) * 2.5) / 4.6) ** 2))));
  const wide = curve([[800, 13], [860, 21], [960, 27], [1060, 30], [1130, 33], [1170, 33]]);
  const strap = (na, ny) => {
    const m = sheet({ from: 0, to: 1, edge: () => [807, 1168], out: () => 1, thick: () => 0, na, ny, fiber: () => [0, 0] });
    const W = na + 1, H = (ny + 1) * W;
    for (let i = 0; i < m.v.length / 3; i += 1) {
      const j = i % H, k = (j % W) / na, y = m.v[i * 3 + 1] - (k > 0.5 ? (k - 0.5) * 26 * step(1100, 1168, m.v[i * 3 + 1]) : 0), a = mix(3.1, wide(y), k);
      const belly = Math.sqrt(Math.max(0, 1 - (2 * k - 1) ** 4)), T = (3 + 8 * belly) * (1 - 0.45 * dip(a, y)) * mix(0.6, 1, step(806, 860, y)), r = wall(a, y) - 3 - (i >= H ? T : (1 - belly) * 3 + dip(a, y) * 2.4);
      m.v[i * 3] = Math.sin(a / D) * r; m.v[i * 3 + 1] = y; m.v[i * 3 + 2] = MID + Math.cos(a / D) * r;
      m.g[i * 2] = Math.round(S(a) * 10); m.g[i * 2 + 1] = Math.round(Math.min(1, dip(a, y) * 1.1 + step(830, 808, y)) * 1000);
    }
    return m;
  };
  const ra = strap(20, 120);
  add("ra left", "Rectus abdominis", "muscle", ra); add("ra right", "Rectus abdominis", "muscle", mirror(ra));

  const bones = (key, name, re, tris) => add(key, name, "bone", join(names(re).map((n) => thin(get(n), tris))));
  bones("ribs", "Ribs", /^(left|right) (fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth) rib$/, 620);
  bones("cartilage", "Costal cartilage", /^(left|right) (fifth|sixth|seventh) costal cartilage$/, 420);
  bones("sternum", "Sternum", /^(body of sternum|xiphoid process)$/, 700);
  bones("spine", "Vertebral column", /^(first|second|third|fourth|fifth) lumbar vertebra$|^(sixth|seventh|eighth|ninth|tenth|eleventh|twelfth) thoracic vertebra$/, 900);
  bones("disks", "Disks", /^intervertebral disk of (first|second|third|fourth|fifth) lumbar vertebra$/, 160);
  bones("pelvis", "Hip bone", /^(left|right) hip bone$/, 4200);
  bones("sacrum", "Sacrum", /^sacrum$/, 1800);

  // What's behind the wall, kept inside it.
  const organ = (key, name, re, tris) => {
    const m = join(names(re).map((n) => get(n))), t = thin(m, tris);
    for (let i = 0; i < t.v.length; i += 3) { const x = t.v[i], z = t.v[i + 2] - MID, a = Math.abs(Math.atan2(x, z)) * D, r = Math.hypot(x, z), most = wall(a, t.v[i + 1]) - 17; if (a < 118 && r > most) { t.v[i] *= most / r; t.v[i + 2] = MID + (z * most) / r; } }
    add(key, name, "gut", t);
  };
  organ("smallintestine", "Small intestine", /jejunum$|ileum$|duodenum$/, 16000);
  organ("largeintestine", "Large intestine", /colon$|cecum|^ileocecal junction$/, 9000);
  organ("liver", "Liver", /hepatovenous segment|caudate lobe of liver/, 6000);
  organ("stomach", "Stomach", /stomach/, 3000);

  // Where the muscles attach, on the body's left.
  const L = (re) => join(names(re).map((n) => get(n)));
  const out = (x, z, nx, nz) => (x * nx + (z - MID) * nz) / Math.hypot(x, z - MID) > 0.15;
  const spot = (key, name, m) => add(key, name, "spot", m);
  spot("at cartilage", "Cartilage of ribs 5 to 7, and the xiphoid process", join([patch(thin(L(/^left (fifth|sixth|seventh) costal cartilage$/), 5000), (x, y, z, nx, ny, nz) => out(x, z, nx, nz) && x < 82), patch(get("xiphoid process"), (x) => x > -1)]));
  const side = (x, y, z) => { const a = Math.atan2(x, z - MID) * D; return a > 58 && a < 118; };
  spot("at ribs", "Outside of ribs 5 to 9", patch(thin(L(/^left (fifth|sixth|seventh|eighth|ninth) rib$/), 14000), (x, y, z, nx, ny, nz) => side(x, y, z) && out(x, z, nx, nz)));
  spot("at low ribs", "Ribs 10 to 12", patch(thin(L(/^left (tenth|eleventh|twelfth) rib$/), 9000), (x, y, z, nx, ny, nz) => { const a = Math.atan2(x, z - MID) * D; return a > 52 && a < 134 && out(x, z, nx, nz); }));
  spot("at crest", "Iliac crest", patch(thin(get("left hip bone"), 16000), (x, y, z) => { const a = Math.atan2(x, z - MID) * D; return a < 128 && y > crest(Math.max(66, a)) - 13 && x > 60; }));
  spot("at pubis", "Pubic crest", patch(thin(get("left hip bone"), 16000), (x, y, z, nx, ny, nz) => x < 34 && y > 780 && z > 105 && (nz > 0.1 || ny > 0.4)));
  const strip = (from, to, lo, hi, r) => { const m = sheet({ from, to, edge: () => [lo, hi], out: r, thick: () => 2, na: 6, ny: 40, fiber: () => [0, 1] }); return { v: m.v, f: m.f }; };
  const half = strip(0, 2.6, 812, 1160, (a, y) => wall(a, y) - 0.5);
  spot("at linea", "Linea alba", join([half, (({ v, f }) => ({ v, f }))(mirror({ ...half, g: [] }))]));
  spot("at fascia", "Thoracolumbar fascia", strip(121, 158, 962, 1060, (a, y) => mix(wall(118, y), 78, step(118, 150, a))));

  const K = 0.48 / 480, angle = (x, z) => Math.atan2(x, z - MID) * D, muscles = PARTS.filter((p) => p.sys === "muscle" || ["sternum", "cartilage"].includes(p.id)).flatMap((p) => [...p.v]);
  JOBS.push({ id: "abs", name: "The abs", parts: PARTS, under: muscles, near: (x, y, z) => Math.hypot(x, z - MID) < 178, place: (x, y, z) => [x * K, (y - 1000) * K, (z - 120) * K], cuts: [{ id: "abs", part: "skin left", thick: 5, sides: [(x, y, z) => z - MID + 75, (x, y, z) => 176 - Math.hypot(x, z - MID), (x) => x, (x, y, z) => 112 - angle(x, z), (x, y, z) => y - Math.max(850, crest(Math.max(0, angle(x, z))) - 22), (x, y) => 1212 - y] }] });
}

// ---------------------------------------------------------------- a limb, stood upright
/** Its middle in the body, how far it leans outward (T) and forward (P): turned to bring its bones onto the line x = 0, z = 0. */
function limb({ at: MID, tilt: T, pitch: P }, from = laid) {
  const cos = Math.cos(T), sin = Math.sin(T), C = Math.cos(P), S = Math.sin(P);
  const into = (x, y, z) => { const a = x - MID[0], b = y - MID[1], c = z - MID[2], v = b * cos - a * sin; return [a * cos + b * sin, v * C - c * S, v * S + c * C]; };
  const back = (x, y, z) => { const v = y * C + z * S; return [x * cos - v * sin + MID[0], v * cos + x * sin + MID[1], z * C - y * S + MID[2]]; };
  const each = (m, fn) => { const v = []; for (let i = 0; i < m.v.length; i += 3) v.push(...fn(m.v[i], m.v[i + 1], m.v[i + 2])); return { ...m, v }; };
  const up = (m) => each(m, into), local = (fn) => (x, y, z) => fn(...into(x, y, z));
  const arm = (re) => { const l = names(re); if (!l.length) throw new Error("no " + re); return join(l.map((n) => up(from(n)))); };
  const PARTS = [], add = (key, name, sys, m) => PARTS.push({ id: key, key, name, sys, ...m });
  /** Fibers along a muscle that runs up and down: round its own middle, height by height. Thin ends are tendon. */
  const along = (m, floor = -1e9) => {
    const at = new Map(), k = (y) => Math.round(y / 8);
    for (let i = 0; i < m.v.length; i += 3) { const r = at.get(k(m.v[i + 1])) ?? { x: 0, z: 0, n: 0, r: 0 }; r.x += m.v[i]; r.z += m.v[i + 2]; r.n += 1; at.set(k(m.v[i + 1]), r); }
    for (const r of at.values()) { r.x /= r.n; r.z /= r.n; }
    for (let i = 0; i < m.v.length; i += 3) { const r = at.get(k(m.v[i + 1])); r.r = Math.max(r.r, Math.hypot(m.v[i] - r.x, m.v[i + 2] - r.z)); }
    const most = Math.max(...[...at].filter(([j]) => j * 8 > floor).map(([, r]) => r.r));
    return grain(m, (x, y, z) => { const r = at.get(k(y)); return [Math.atan2(x - r.x, z - r.z) * 14, y < floor ? 1 : 1 - step(0.24, 0.5, r.r / most)]; });
  };
  const muscle = (key, name, list) => add(key, name, "muscle", join(list.map((re) => along(arm(re)))));
  /** Each triangle in four, so a small place on a plain bone has a smooth edge. */
  const finer = (m) => { const v = [...m.v], f = [], mid = new Map(), half = (a, b) => { const k = a < b ? `${a},${b}` : `${b},${a}`; if (!mid.has(k)) { mid.set(k, v.length / 3); for (let q = 0; q < 3; q += 1) v.push((m.v[a * 3 + q] + m.v[b * 3 + q]) / 2); } return mid.get(k); }; for (let i = 0; i < m.f.length; i += 3) { const [a, b, c] = m.f.slice(i, i + 3), x = half(a, b), y = half(b, c), z = half(c, a); f.push(a, x, z, x, b, y, z, y, c, x, y, z); } return { v, f }; };
  const bone = (key, name, re, tris) => add(key, name, "bone", thin(arm(re), tris));
  // Where each muscle meets its bone: the bone within a few millimeters of that end of it.
  const fine = new Map(), boneOf = (re) => { if (!fine.has(re.source)) { let m = arm(re); while (m.f.length / 3 < 12000) m = finer(m); fine.set(re.source, m); } return fine.get(re.source); };
  const touch = (key, name, bones, muscles, pass, near, not = () => false, lift = 0.9) => {
    const pts = []; for (const re of muscles) { const m = finer(finer(arm(re))); for (let i = 0; i < m.v.length; i += 3) if (pass(m.v[i], m.v[i + 1], m.v[i + 2])) pts.push([m.v[i], m.v[i + 1], m.v[i + 2]]); }
    const grid = new Map(), id = (a, b, c) => ((Math.floor(a / near) + 500) * 1000 + Math.floor(b / near) + 500) * 1000 + Math.floor(c / near) + 500; for (const p of pts) { const k = id(...p); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p); }
    const by = (x, y, z) => { for (let a = -1; a < 2; a += 1) for (let b = -1; b < 2; b += 1) for (let c = -1; c < 2; c += 1) for (const p of grid.get(id(x + a * near, y + b * near, z + c * near)) ?? []) if ((p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2 < near * near) return true; return false; };
    add(key, name, "spot", join(bones.map((re) => patch(boneOf(re), (x, y, z) => !not(x, y, z) && by(x, y, z), lift, true)).filter((m) => m.f.length)));
    if (!PARTS.at(-1).f.length) throw new Error("nothing touches at " + key);
  };
  const span = (re) => { const m = arm(re).v.filter((_, i) => i % 3 === 1); return [Math.min(...m), Math.max(...m)]; };
  /** The muscles so far. */
  const flesh = (pass = () => true) => PARTS.filter((p) => p.sys === "muscle").flatMap((p) => { const o = []; for (let i = 0; i < p.v.length; i += 3) if (pass(p.v[i], p.v[i + 1], p.v[i + 2])) o.push(p.v[i], p.v[i + 1], p.v[i + 2]); return o; });
  return { up, local, back, arm, PARTS, add, along, muscle, finer, bone, touch, span, flesh };
}
const angle = (x, z) => Math.atan2(x, z) * D;

// ---------------------------------------------------------------- the upper arm, the body's left
{
  // Stood upright: the arm hangs a little outward, so it is turned to bring its bone onto the line x = 0, z = 0. Its muscles are all BodyParts3D's own.
  const { up, local, back, arm, PARTS, add, muscle, finer, bone, touch, span } = limb(POSED.place.arm);
  const L = { biceps: [/^long head of left biceps brachii$/, /^short head of left biceps brachii$/], cb: [/^left coracobrachialis$/], brachialis: [/^left brachialis$/], triceps: [/^long head of left triceps brachii$/, /^lateral head of left triceps brachii$/, /^medial head of left triceps brachii$/], deltoid: [/^(acromial|clavicular|spinal) part of left deltoid$/] };
  muscle("biceps", "Biceps brachii", L.biceps); muscle("cb", "Coracobrachialis", L.cb); muscle("brachialis", "Brachialis", L.brachialis); muscle("triceps", "Triceps brachii", L.triceps);
  // The deltoid's fibers fan out from where it ends on the humerus.
  const delt = arm(L.deltoid[0]), low = Math.min(...delt.v.filter((_, i) => i % 3 === 1));
  add("deltoid", "Deltoid", "muscle", grain(finer(delt), (x, y, z) => { const s = Math.atan2(x + 20, z) * 45 - 70; return [Math.atan2(s, y - low + 14) * 62, 1 - step(4, 22, y - low)]; }));

  bone("humerus", "Humerus", /^left humerus$/, 4000); bone("scapula", "Scapula", /^left scapula$/, 6000); bone("clavicle", "Clavicle", /^left clavicle$/, 1200);
  bone("radius", "Radius", /^left radius$/, 900); bone("ulna", "Ulna", /^left ulna$/, 900);
  add("artery", "Brachial artery", "heart", thin(arm(/^left brachial artery$/), 1600)); add("vein", "Brachial vein", "heart", thin(arm(/^left medial brachial vein$/), 1400));

  const H = [/^left humerus$/], S = [/^left scapula$/];
  for (const [k, list] of Object.entries(L)) for (const re of list) console.log(k, re.source, span(re).map(Math.round).join(" to "));
  // The deltoid passes in front of the coracoid process without joining it.
  const tip = (() => { const m = arm(L.cb[0]); let b = 0; for (let i = 0; i < m.v.length; i += 3) if (m.v[i + 1] > m.v[b + 1]) b = i; return m.v.slice(b, b + 3); })();
  const nearCoracoid = (x, y, z) => Math.hypot(x - tip[0], z - tip[2]) < 26 && y < tip[1] + 9;
  console.log("coracoid tip", tip.map(Math.round));
  touch("at rim", "Clavicle, acromion and spine of the scapula", [/^left clavicle$/, ...S], L.deltoid, (x, y) => y > 118, 5, nearCoracoid);
  touch("at tuberosity", "Deltoid tuberosity", H, L.deltoid, (x, y) => y < low + 38, 9);
  touch("at coracoid", "Coracoid process", S, [L.cb[0], L.biceps[1]], (x, y) => y > span(L.cb[0])[1] - 14, 9);
  touch("at above socket", "Just above the shoulder socket", S, [L.biceps[0]], (x, y) => y > span(L.biceps[0])[1] - 26, 9);
  touch("at radius", "Radial tuberosity", [/^left radius$/], [L.biceps[0]], (x, y) => y < span(L.biceps[0])[0] + 16, 8);
  touch("at inner humerus", "Inner side of the humerus, halfway down", H, L.cb, (x, y) => y < span(L.cb[0])[0] + 30, 7);
  touch("at front humerus", "Front of the humerus, lower half", H, L.brachialis, (x, y) => y > -118, 7);
  touch("at ulna", "Front of the ulna, just below the elbow", [/^left ulna$/], L.brachialis, (x, y) => y < span(L.brachialis[0])[0] + 26, 9);
  touch("at below socket", "Just below the shoulder socket", S, [L.triceps[0]], (x, y) => y > span(L.triceps[0])[1] - 22, 9);
  touch("at back humerus", "Back of the humerus", H, [L.triceps[1], L.triceps[2]], (x, y) => y > -112, 7);
  touch("at olecranon", "Olecranon, the point of the elbow", [/^left ulna$/], L.triceps, (x, y) => y < -104, 9);

  const K = 0.95 / 1000;
  // The front and outside of the arm, over the top of the shoulder; the trunk beside it stays.
  const trunk = (x, y, z) => { const a = angle(x, z); return mix((a < -20 && a > -170 ? 54 : 96) - Math.hypot(x, z), x + 96, step(84, 112, y)); }, round_ = (x, y, z) => { const a = angle(x, z); return Math.min(a + 62, 132 - a) * (Math.hypot(x, z) / 57); };
  JOBS.push({ id: "arm", name: "The upper arm", parts: PARTS, under: PARTS.filter((p) => p.sys === "muscle").flatMap((p) => [...p.v]), up, local, back, near: (x, y, z) => trunk(x, y, z) > -4, place: (x, y, z) => [x * K, y * K, z * K], cuts: [
  // The back of the arm is a second piece, up to the armpit.
    { id: "arm", part: "skin", thick: 4, sides: [(x, y) => y + 150, (x, y) => 214 - y, trunk, round_] },
    { id: "arm back", part: "skin back", thick: 4, sides: [(x, y) => y + 150, (x, y) => 96 - y, trunk, (x, y, z) => -round_(x, y, z)] },
  ] });
}

// ---------------------------------------------------------------- the forearm, the body's left
{
  const { up, local, back, arm, PARTS, add, along, bone, touch, flesh } = limb(POSED.place.forearm), WRIST = -117;
  const L = {
    br: [/^left brachioradialis$/], pt: [/^(humeral|ulnar) head of left pronator teres$/], fcr: [/^left flexor carpi radialis$/], fcu: [/^(humeral|ulnar) head of left flexor carpi ulnaris$/], fds: [/^left flexor digitorum superficialis$/],
    ecr: [/^left extensor carpi radialis longus$/, /^left extensor carpi radialis brevis$/], ed: [/^left extensor digitorum$/], ecu: [/^left extensor carpi ulnaris$/],
  };
  const NAMES = { br: "Brachioradialis", pt: "Pronator teres", fcr: "Flexor carpi radialis", fcu: "Flexor carpi ulnaris", fds: "Flexor digitorum superficialis", ecr: "Extensor carpi radialis", ed: "Extensor digitorum", ecu: "Extensor carpi ulnaris" };
  const list = (l) => l.flatMap((re) => names(re)).map((n) => along(up(laid(n)), WRIST + 25));
  /** Down to the wrist: past it, the tendons stay under the skin of the hand. */
  const above = (m) => { const g = new Map(); for (let i = 0; i < m.v.length; i += 3) g.set(m.v.slice(i, i + 3).join(), m.g.slice((i / 3) * 2, (i / 3) * 2 + 2)); const [top] = cut({ v: m.v, f: m.f }, (x, y) => y - WRIST); return { ...top, g: Array.from({ length: top.v.length / 3 }, (_, i) => g.get(top.v.slice(i * 3, i * 3 + 3).join()) ?? [0, 1000]).flat() }; };
  for (const [k, l] of Object.entries(L)) { const m = join(list(l)); if (k === "br" || k === "pt") add(k, NAMES[k], "muscle", m); else { add(k, NAMES[k], "muscle", above(m)); add(`${k} all`, NAMES[k], "muscle", m); } }
  const superficial = flesh((x, y) => y > WRIST - 8 && y < 150);
  add("deep front", "Deep flexors", "muscle", above(join(list([/^left flexor digitorum profundus$/, /^left flexor pollicis longus$/, /^left pronator quadratus$/]))));
  add("deep back", "Deep extensors", "muscle", above(join(list([/^left supinator$/, /^left abductor pollicis longus$/, /^left extensor pollicis (brevis|longus)$/, /^left extensor indicis$/]))));
  bone("humerus", "Humerus", /^left humerus$/, 3000); bone("radius", "Radius", /^left radius$/, 900); bone("ulna", "Ulna", /^left ulna$/, 900);
  const CARPALS = /^left (scaphoid|lunate|triquetral|pisiform|trapezium|trapezoid|capitate|hamate)$/, METAS = /^left (first|second|third|fourth|fifth) metacarpal bone$/;
  bone("hand", "Hand bones", /^(left (scaphoid|lunate|triquetral|pisiform|trapezium|trapezoid|capitate|hamate|(first|second|third|fourth|fifth) metacarpal bone)|(proximal|distal) phalanx of left thumb)$/, 7000);
  bone("fingers", "Finger bones", /^proximal phalanx of left (index|middle|ring|little) finger$/, 1500); bone("tips", "Finger bones", /^(middle|distal) phalanx of left (index|middle|ring|little) finger$/, 2400);
  add("artery", "Radial and ulnar arteries", "heart", thin(arm(/^left (radial|ulnar) artery$/), 3000));

  const HUM = [/^left humerus$/], RAD = [/^left radius$/], TOP = (y0) => (x, y) => y > y0;
  touch("at medial", "Medial epicondyle, the bump on the inner side of the elbow", HUM, [...L.fcr, ...L.fds, ...L.fcu, ...L.pt], (x, y) => x < -10 && y > 108, 9);
  touch("at lateral", "Lateral epicondyle, the bump on the outer side of the elbow", HUM, [L.ecr[1], ...L.ed, ...L.ecu], (x, y) => y > 122, 10);
  touch("at ridge", "Ridge above the lateral epicondyle", HUM, L.br, TOP(150), 9);
  touch("at styloid", "Lower end of the radius, thumb side", RAD, L.br, (x, y) => y < -92, 8);
  touch("at mid radius", "Outer side of the radius, halfway down", RAD, L.pt, (x, y) => y < 22, 6);
  touch("at second front", "Base of the 2nd metacarpal, palm side", [METAS], L.fcr, (x, y) => y < -140, 10, (x) => x < -4 || x > 22);
  touch("at second back", "Bases of the 2nd and 3rd metacarpals, back of the hand", [METAS], L.ecr, (x, y) => y < -142, 9, (x, y, z) => z > -2 || x > 20);
  touch("at pisiform", "Pisiform, the small round bone of the wrist", [CARPALS], L.fcu, (x, y) => y < -112, 6, (x, y, z) => x > -17 || z < 5);
  touch("at fifth", "Base of the 5th metacarpal, back of the hand", [METAS], L.ecu, (x, y) => y < -146, 9, (x) => x > -14);
  touch("at finger fronts", "Middle bones of the four fingers, palm side", [/^middle phalanx of left (index|middle|ring|little) finger$/], L.fds, (x, y) => y < -225, 6);
  touch("at finger backs", "Middle and end bones of the four fingers, back", [/^(middle|distal) phalanx of left (index|middle|ring|little) finger$/], L.ed, (x, y) => y < -225, 5);

  const K = 0.95 / 1000, near = (x, y, z) => 62 - Math.hypot(x, z), low = (x, y) => y - WRIST - 1, high = (x, y) => 138 - y;
  const front = (x, y, z) => { const a = angle(x, z); return Math.min(a + 100, 92 - a) * (Math.hypot(x, z) / 57); };
  JOBS.push({ id: "forearm", name: "The forearm", parts: PARTS, under: superficial, up, local, back, near: (x, y, z) => near(x, y, z) > -4, place: (x, y, z) => [x * K, y * K, z * K], cuts: [
    { id: "forearm", part: "skin", thick: 4, sides: [low, high, near, front] },
    { id: "forearm back", part: "skin back", thick: 4, sides: [low, high, near, (x, y, z) => -front(x, y, z)] },
  ] });
}

// ---------------------------------------------------------------- the legs, the body's left: they lie as they were modeled
const LEGS = { male: { thigh: { at: [97, 615, 85], tilt: -0.07, pitch: 0 }, leg: { at: [76, 195, 62], tilt: 0, pitch: 0 } }, female: { thigh: { at: [108, 719, 92], tilt: 0, pitch: 0 }, leg: { at: [133, 327, 57], tilt: 0, pitch: 0 } } };
const FOOT = /^left (calcaneus|talus|cuboid bone|(medial|intermediate|lateral) cuneiform bone|(first|second|third|fourth|fifth) metatarsal bone)$|^navicular bone of left foot$|^proximal phalanx of left \w+ toe$|^distal phalanx of left big toe$/, TOES = /^(middle|distal) phalanx of left (second|third|fourth|little) toe$/;
/** The thigh's parts, in its own frame. `get_`: a part of this body by its name. */
function thigh(frame, get_ = get) {
  const { up, local, back, PARTS, add, muscle, bone, touch, span, arm } = limb(frame, get_);
  const L = { sartorius: [/^left sartorius$/], rf: [/^left rectus femoris$/], vl: [/^left vastus lateralis$/], vm: [/^left vastus medialis$/], al: [/^left adductor longus$/], gracilis: [/^left gracilis$/], bf: [/^long head of left biceps femoris$/, /^short head of left biceps femoris$/], st: [/^left semitendinosus$/], sm: [/^left semimembranosus$/] };
  const NAMES = { sartorius: "Sartorius", rf: "Rectus femoris", vl: "Vastus lateralis", vm: "Vastus medialis", al: "Adductor longus", gracilis: "Gracilis", bf: "Biceps femoris", st: "Semitendinosus", sm: "Semimembranosus" };
  for (const k of Object.keys(L)) muscle(k, NAMES[k], L[k]);
  const showing = PARTS.map((p) => p.v);
  muscle("deep front", "Vastus intermedius", [/^left vastus intermedius$/]); muscle("deep inside", "Deep adductors", [/^left adductor (magnus|brevis|minimus)$/, /^left pectineus$/]);
  bone("femur", "Femur", /^left femur$/, 5000); bone("pelvis", "Hip bone", /^left hip bone$/, 6000); bone("patella", "Patella", /^left patella$/, 500);
  bone("tibia", "Tibia", /^left tibia$/, 1600); bone("fibula", "Fibula", /^left fibula$/, 900);
  add("artery", "Femoral artery", "heart", thin(arm(/^left femoral artery$/), 1400)); add("vein", "Femoral vein", "heart", thin(arm(/^left femoral vein$/), 1400)); showing.push(PARTS.at(-2).v, PARTS.at(-1).v);
  const HIP = [/^left hip bone$/], FEMUR = [/^left femur$/], TIBIA = [/^left tibia$/], top = (l, d) => { const y = span(l)[1] - d; return (x, h) => h > y; }, low = (l, d) => { const y = span(l)[0] + d; return (x, h) => h < y; };
  for (const [k, l] of Object.entries(L)) for (const re of l) console.log(k, re.source, span(re).map(Math.round).join(" to "));
  const kneecap = arm(/^left patella$/).v.filter((_, i) => i % 3 === 1), under = Math.min(...kneecap);
  touch("at asis", "Front corner of the hip bone", HIP, L.sartorius, top(L.sartorius[0], 14), 12);
  touch("at aiis", "Hip bone, just above the hip joint", HIP, L.rf, top(L.rf[0], 16), 12);
  touch("at outer femur", "Outer side of the femur", FEMUR, L.vl, (x, y) => y > -130, 7, (x) => x < 0);
  touch("at inner femur", "Inner side of the femur", FEMUR, L.vm, (x, y) => y > -150, 8, (x, y, z) => angle(x - FEMURX(y), z) > -10);
  touch("at patella", "Patella, the kneecap", [/^left patella$/], [...L.rf, ...L.vl, ...L.vm], () => true, 9);
  touch("at tuberosity", "Tibial tuberosity, the bump below the kneecap", TIBIA, L.rf, (x, y) => y < under - 20, 9);
  touch("at pubis", "Pubis", HIP, [...L.al, ...L.gracilis], (x, y) => y > 150, 9);
  touch("at line", "Ridge down the back of the femur (linea aspera)", FEMUR, [...L.al, L.bf[1]], (x, y) => y > -160 && y < 90, 9);
  touch("at pes", "Inner side of the top of the tibia", TIBIA, [...L.sartorius, ...L.gracilis, ...L.st], (x, y) => y < -270, 9);
  touch("at ischium", "Ischial tuberosity, the bone you sit on", HIP, [L.bf[0], ...L.st, ...L.sm], (x, y) => y > 110, 10);
  touch("at fibula", "Head of the fibula", [/^left fibula$/], L.bf, (x, y) => y < -240, 9);
  touch("at back tibia", "Back of the inner side of the tibia, at the top", TIBIA, L.sm, low(L.sm[0], 26), 9, (x, y, z) => z > 2);
  const K = 0.74 / 1000, groin = (x, y) => Math.min(292, 196 + (x + 85) * 1.12) - y, near = (x, y, z) => Math.min(112 - Math.hypot(x, z), x + 0.07 * y + 86), front = (x, y, z) => { const a = angle(x, z); return Math.min(a + 112, 100 - a) * (Math.hypot(x, z) / 57); };
  JOBS.push({ id: "thigh", name: "The thigh", parts: PARTS, under: showing.flat(), up, local, back, near: (x, y, z) => near(x, y, z) > -4 && y < 300, place: (x, y, z) => [x * K, y * K, z * K], cuts: [
    { id: "thigh", part: "skin", thick: 5, sides: [(x, y) => y + 268, groin, near, front] },
    { id: "thigh back", part: "skin back", thick: 5, sides: [(x, y) => y + 268, (x, y) => 78 - y, near, (x, y, z) => -front(x, y, z)] },
  ] });
}
/** The middle of the femur's shaft, across, by height. */
const FEMURX = curve([[-250, -8], [-150, 0], [0, 6], [100, 18], [200, 10]]);
function calf(frame, get_ = get) {
  const { up, local, back, PARTS, add, along, bone, touch, span, arm, flesh } = limb(frame, get_), ANKLE = -198;
  const L = { ta: [/^left tibialis anterior$/], edl: [/^left extensor digitorum longus$/], fl: [/^left fibularis longus$/], gastroc: [/^(lateral|medial) head of left gastrocnemius$/], soleus: [/^left soleus$/] }, HEEL = /^left calcaneal tendon$/;
  const NAMES = { ta: "Tibialis anterior", edl: "Extensor digitorum longus", fl: "Fibularis longus" };
  const list = (l) => l.flatMap((re) => names(re)).map((n) => along(up(get_(n)), ANKLE + 45));
  const above = (m) => { const g = new Map(); for (let i = 0; i < m.v.length; i += 3) g.set(m.v.slice(i, i + 3).join(), m.g.slice((i / 3) * 2, (i / 3) * 2 + 2)); const [top] = cut({ v: m.v, f: m.f }, (x, y) => y - ANKLE); return { ...top, g: Array.from({ length: top.v.length / 3 }, (_, i) => g.get(top.v.slice(i * 3, i * 3 + 3).join()) ?? [0, 1000]).flat() }; };
  for (const k of Object.keys(NAMES)) { const m = join(list(L[k])); add(k, NAMES[k], "muscle", above(m)); add(`${k} all`, NAMES[k], "muscle", m); }
  // Both calf muscles end in the one tendon. It comes away with the deeper one.
  const tendon = grain(up(get_("left calcaneal tendon")), (x) => [x * 14, 1]), gastroc = join(L.gastroc.flatMap((re) => names(re)).map((n) => along(up(get_(n))))), soleus = join(list(L.soleus));
  add("gastroc", "Gastrocnemius", "muscle", gastroc); add("gastroc all", "Gastrocnemius", "muscle", join([gastroc, tendon]));
  add("soleus", "Soleus", "muscle", above(join([soleus, tendon]))); add("soleus all", "Soleus", "muscle", join([soleus, tendon]));
  const showing = flesh((x, y) => y > ANKLE - 8 && y < 215);
  add("deep front", "Deep muscles of the front and side", "muscle", above(join(list([/^left extensor hallucis longus$/, /^left fibularis (brevis|tertius)$/]))));
  add("deep back", "Deep muscles of the calf", "muscle", above(join(list([/^left tibialis posterior$/, /^left flexor (digitorum|hallucis) longus$/, /^left popliteus$/, /^left plantaris$/]))));
  bone("femur", "Femur", /^left femur$/, 4200); bone("patella", "Patella", /^left patella$/, 400); bone("tibia", "Tibia", /^left tibia$/, 1692); bone("fibula", "Fibula", /^left fibula$/, 1124);
  bone("foot", "Foot bones", FOOT, 7000); bone("toes", "Toe bones", TOES, 1800);
  add("artery", "Tibial arteries", "heart", thin(arm(/^left (anterior|posterior) tibial artery$/), 4000));
  const TIBIA = [/^left tibia$/], FIBULA = [/^left fibula$/], ARCH = [/^left (medial cuneiform|first metatarsal) bone$/];
  for (const [k, l] of Object.entries(L)) for (const re of l) console.log(k, re.source, span(re).map(Math.round).join(" to "));
  touch("at outer tibia", "Outer side of the tibia, upper half", TIBIA, L.ta, (x, y) => y > 10, 6);
  touch("at front fibula", "Front of the fibula", FIBULA, L.edl, (x, y) => y > -90, 6, (x, y, z) => z < -3);
  touch("at outer fibula", "Outer side of the fibula, upper half", FIBULA, L.fl, (x, y) => y > 0, 5, (x, y, z) => z > -3);
  touch("at condyles", "Lower end of the femur, at the back", [/^left femur$/], L.gastroc, (x, y) => y > 190, 9, (x, y, z) => z > 4);
  touch("at soleus", "Back of the fibula and tibia, at the top", [...TIBIA, ...FIBULA], L.soleus, (x, y) => y > 40, 5, (x, y, z) => z > 6);
  touch("at arch", "Bones of the arch, on the inner side of the foot", ARCH, L.ta, (x, y) => y < -205, 9, (x, y) => y < -234);
  touch("at sole", "The same bones of the arch, from underneath", ARCH, L.fl, (x, y) => y < -225, 14, (x, y) => y > -234);
  touch("at toes", "Middle and end bones of the four small toes, on top", [TOES], L.edl, (x, y, z) => z > 80, 6);
  touch("at heel", "Heel bone (calcaneus)", [/^left calcaneus$/], [HEEL], (x, y) => y < -222, 7);
  const K = 0.8 / 1000, low = (x, y) => y - ANKLE - 1, high = (x, y) => 205 - y, near = (x, y, z) => Math.min(104 - Math.hypot(x, z), x + 68), front = (x, y, z) => { const a = angle(x, z + 6); return Math.min(a + 72, 118 - a) * (Math.hypot(x, z) / 57); };
  JOBS.push({ id: "leg", name: "The lower leg", parts: PARTS, under: showing, up, local, back, near: (x, y, z) => near(x, y, z) > -4, place: (x, y, z) => [x * K, y * K, z * K], cuts: [
    { id: "leg", part: "skin", thick: 4, sides: [low, high, near, front] },
    { id: "leg back", part: "skin back", thick: 4, sides: [low, high, near, (x, y, z) => -front(x, y, z)] },
  ] });
}
thigh(LEGS.male.thigh); calf(LEGS.male.leg);

// ---------------------------------------------------------------- the whole body, with each region's piece of skin by itself
const PLACE = 0.00045, pointwise = (v, fn) => { const o = new Array(v.length); for (let i = 0; i < v.length; i += 3) { const p = fn(v[i], v[i + 1], v[i + 2]); for (let k = 0; k < 3; k += 1) o[i + k] = p[k]; } return o; };
/** One body: its skin lifted clear of every region's muscles, cut, and packed, with the cloths over it. */
function bodyOf(name, cloths, jobs) {
  WINDOWS = []; PIECES = {};
  for (const j of jobs) {
    const [first, ...rest] = j.cuts;
    lift(first.id, j.name, j.under, first.sides, j.near, j.gap);
    for (const c of rest) WINDOWS.push({ id: c.id, name: j.name, sides: c.sides });
  }
  const pieces = carve();
  // How far each point goes with its arm when the body is turned over (left above 0, right below).
  const grid = new Map(), id = (x, y, z) => `${Math.floor(x / 12)},${Math.floor(y / 12)},${Math.floor(z / 12)}`;
  for (let i = 0; i < ARMS.length; i += 1) { const k = id(...SKIN.v.slice(i * 3, i * 3 + 3)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); }
  const armAt = (x, y, z) => { let best = 1e9, a = 0; for (let p = -1; p < 2; p += 1) for (let q = -1; q < 2; q += 1) for (let r = -1; r < 2; r += 1) for (const i of grid.get(id(x + p * 12, y + q * 12, z + r * 12)) ?? []) { const d = (SKIN.v[i * 3] - x) ** 2 + (SKIN.v[i * 3 + 1] - y) ** 2 + (SKIN.v[i * 3 + 2] - z) ** 2; if (d < best) { best = d; a = ARMS[i]; } } return Math.round(a * 1000); };
  for (const j of jobs) {
    const parts = [...j.parts, ...j.cuts.map((c) => ({ id: c.part, key: c.part, name: "Skin and fat", sys: "skin", ...flap(j.up(PIECES[c.id]), c.thick) }))];
    pack(j.file, parts, j.place); console.log(parts.map((p) => `${p.id}:${p.f.length / 3}`).join(" | "));
  }
  pack(name, [...pieces.map(({ m, of }, i) => ({ id: of.length ? `over ${of.join(" ")} ${i}` : "rest", key: of.join(" ") || null, name: of.length ? jobs.find((j) => j.id === of[0]).name : "Skin", sys: "skin", ...m, a: Array.from({ length: m.v.length / 3 }, (_, i) => armAt(m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2])) })), ...cloths.map(([id, c]) => ({ id, key: null, name: "Cloth", sys: "skin", ...cloth(SKIN, c) }))], (x, y, z) => [x * PLACE, (y - 780) * PLACE, (z - 100) * PLACE]);
}
const same = (x) => x;
for (const j of JOBS) ends(j.parts, j.id);
bodyOf("cadaver", [["cloth", { wide: 190, low: 590, high: 844, table: -52 }], ["cloth back", { wide: 186, low: 590, high: 850, table: 0, back: true }]], JOBS.map((j) => {
  const { up = same, local = same, back } = j;
  return { ...j, file: j.id, up, under: back ? pointwise(j.under, back) : j.under, near: local(j.near), cuts: j.cuts.map((c) => ({ ...c, sides: c.sides.map(local) })) };
}));

// ---------------------------------------------------------------- the female body
{
  // The Atlas's skin and hip bones, in meters, brought to this body's place: heels down, its back at the same height.
  const atlas = (file) => readGlb(path.join(process.argv[3], file)).map((m) => ({ ...m, v: pointwise(m.v, (x, y, z) => [x * 1000 + 8, y * 1000 + 862, z * 1000 + 162]) }));
  const bone = atlas("3d-vh-f-pelvis.glb"), hips = (re) => join(bone.filter((m) => re.test(m.name)).map((m) => weld(m, 0.01)));
  SKIN = smoothed(smoothed(thin(weld(atlas("3d-vh-f-skin.glb")[0], 0.01), 80000), (x, y, z) => Math.abs(x) < 70 && y > 770 && y < 930 && z > 20, 500), (x, y, z) => y > 1210 && y < 1330 && z > 190 && Math.abs(x) > 40, 60);
  const her = pose(SKIN, { was: { arm: { at: [219, 1286, 74], tilt: 0.2, pitch: 0.06 }, forearm: { at: [300, 1078, 98], tilt: 0.5, pitch: 0.12 } }, tilts: [0.15, 0.3], joints: { shoulder: FITS.arm.to([-22, 146, 4]), elbow: 118, wrist: -137 }, ...TABLE });
  SKIN = her.skin; ARMS = her.arm;
  const place = (p, legs) => ({ shoulder: p.shoulder, axis: p.axis, prone: p.prone, ...p.place, ...legs });
  writeFileSync(new URL("../../lib/labs/dissection/placed.ts", import.meta.url), `// Written by regions.mjs: where each body's left arm lies on the table (mm, radians), and how far it turns at the shoulder when the body is turned over.\nexport const PLACED = ${JSON.stringify({ male: place(POSED, LEGS.male), female: place(her, LEGS.female) }, (_, v) => (typeof v === "number" ? Math.round(v * 1e5) / 1e5 : v), 2)} satisfies Record<"male" | "female", Record<"arm" | "forearm" | "thigh" | "leg", { at: number[]; tilt: number; pitch: number }> & { shoulder: number[]; axis: number[]; prone: number }>;\n`);
  bodyOf("cadaver-f", [["cloth", { wide: 232, low: 690, high: 938, table: -48 }], ["cloth back", { wide: 228, low: 690, high: 944, table: 0, back: true }], ["cloth chest", { wide: 158, low: 1196, high: 1392, table: 40 }]], JOBS.map((j) => {
    const f = FITS[j.id], lies = her.place[j.id] ?? LEGS.female[j.id], limb_ = lies ? limb(lies) : null, up = limb_?.up ?? same, local = limb_?.local ?? same, to = (x, y, z) => f.to([x, y, z]), was = (fn) => local((x, y, z) => fn(...f.from([x, y, z])));
    // The bones on the far side of the elbow follow the other half of the arm: hers bends there more than his.
    const other = { arm: "forearm", forearm: "arm" }[j.id], here = other && limb(POSED.place[j.id]), there = other && limb(POSED.place[other]), hers = other && limb(her.place[other]), into = (l, p) => l.up({ v: p, f: [] }).v;
    const past = (x, y, z) => { const p = to(x, y, z); if (!other || (j.id === "arm" ? y > -60 : y < 70)) return p; const q = into(there, here.back(x, y, z)), h = j.id === "arm" ? q[1] : y, t = j.id === "arm" ? step(153, 83, h) : step(83, 153, h); if (!t) return p; const o = into(limb_, hers.back(...FITS[other].to(q))); return p.map((v, k) => mix(v, o[k], t)); };
    let parts = j.parts.map((p) => ({ ...p, v: pointwise(p.v, past) }));
    if (j.id === "abs") {
      const near = (id, most) => { const at = parts.find((p) => p.id === id).v; return (x, y, z) => { for (let i = 0; i < at.length; i += 3) if ((at[i] - x) ** 2 + (at[i + 1] - y) ** 2 + (at[i + 2] - z) ** 2 < most * most) return true; return false; }; };
      const mine = hips(/compact_bone_[LR]$/), left = hips(/compact_bone_L$/);
      const crest = near("at crest", 14), pubis = near("at pubis", 13), own = { pelvis: thin(mine, 8000), sacrum: thin(hips(/sacrum/), 1800), "at crest": patch(thin(left, 16000), (x, y, z) => x > 60 && crest(x, y, z)), "at pubis": patch(thin(left, 16000), (x, y, z) => x < 40 && pubis(x, y, z)) };
      parts = parts.map((p) => (own[p.id] ? { id: p.id, key: p.key, name: p.name, sys: p.sys, ...own[p.id] } : p));
    }
    const c = f.to([0, 1000, 120]), k = REGIONS.find((r) => r.id === j.id).scale;
    return { ...j, gap: j.id === "arm" ? 10 : 7, file: `${j.id}-f`, parts, up, near: was(j.near), under: limb_ ? pointwise(pointwise(j.under, past), limb_.back) : pointwise(j.under, to), place: limb_ ? (x, y, z) => [x * k, y * k, z * k] : (x, y, z) => [(x - c[0]) * k, (y - c[1]) * k, (z - c[2]) * k],
      cuts: j.cuts.map((x) => ({ ...x, thick: x.thick + 1, sides: [...x.sides.map(was), ...(j.id === "abs" ? [(x_, y) => 1204 - y] : [])] })) };
  }));
}
