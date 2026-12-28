// Packs the close-up regions of the dissection table: node regions.mjs <folder of BodyParts3D .obj files>
// BodyParts3D: (c) The Database Center for Life Science, CC BY 4.0.
// BodyParts3D has no rectus abdominis, internal oblique or transversus
// abdominis. Those three are drawn here, to fit this body's own bones and
// external oblique, from their textbook attachments. They are not scans.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pack, readObj, thin, weld } from "./pack.mjs";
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
function patch(m, pass, lift = 0.9) {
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
  if (!f.length) throw new Error("an empty attachment");
  return { v, f };
}

// ---------------------------------------------------------------- the belly wall
{
  // Everything here goes round an upright line inside the trunk: an angle from the front (0) to the side (90), a height, and a distance out. Drawn for the body's left (+x), mirrored for the right.
  const MID = 90, D = 180 / Math.PI;
  const eo = get("left external oblique"), skin = get("skin");
  const cell = { a: 1.5, y: 3 };
  /** How far out a surface reaches, by angle and height, with holes filled and bumps smoothed. */
  const reach = (m, most, passes) => {
    const NA = 90, NY = 190, r = new Float64Array(NA * NY);
    for (let i = 0; i < m.v.length; i += 3) {
      const [x, y, z] = [m.v[i], m.v[i + 1], m.v[i + 2]], a = Math.atan2(x, z - MID) * D, d = Math.hypot(x, z - MID);
      const k = Math.round(a / cell.a), j = Math.round((y - 740) / cell.y);
      if (k >= 0 && k < NA && j >= 0 && j < NY && d < most(a)) r[j * NA + k] = Math.max(r[j * NA + k], d);
    }
    for (let round = 0; round < 200 && r.includes(0); round += 1) { const was = r.slice(); for (let j = 0; j < NY; j += 1) for (let k = 0; k < NA; k += 1) if (!was[j * NA + k]) { let s = 0, n = 0; for (const [p, q] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const o = was[(j + p) * NA + k + q]; if (k + q >= 0 && k + q < NA && o) { s += o; n += 1; } } if (n) r[j * NA + k] = s / n; } }
    for (let round = 0; round < passes; round += 1) { const was = r.slice(); for (let j = 0; j < NY; j += 1) for (let k = 0; k < NA; k += 1) { const at = (p, q) => was[Math.max(0, Math.min(NY - 1, j + p)) * NA + Math.max(0, Math.min(NA - 1, k + q))]; r[j * NA + k] = (at(0, 0) * 4 + at(1, 0) + at(-1, 0) + at(0, 1) + at(0, -1)) / 8; } }
    return (a, y) => { const u = Math.max(0, Math.min(NA - 1.001, a / cell.a)), w = Math.max(0, Math.min(NY - 1.001, (y - 740) / cell.y)), k = Math.floor(u), j = Math.floor(w); return mix(mix(r[j * NA + k], r[j * NA + k + 1], u - k), mix(r[(j + 1) * NA + k], r[(j + 1) * NA + k + 1], u - k), w - j); };
  };
  const wall = reach(eo, () => 999, 14), skinAt = reach(skin, (a) => (a < 60 ? 172 : 164), 5), outside = (a, y) => Math.max(skinAt(a, y), wall(a, y) + 8);
  /** A sheet with a thickness. `edge(a)`: its bottom and top. `out`: how far out, and `thick`, at a place on it. */
  const sheet = ({ from, to, edge, out, thick, na = 60, ny = 70, fiber }) => {
    const v = [], f = [], g = [];
    for (const inner of [0, 1]) for (let j = 0; j <= ny; j += 1) for (let k = 0; k <= na; k += 1) {
      const y0 = j / ny, lo = typeof from === "function" ? from(mix(800, 1170, y0)) : from, a = mix(lo, to, k / na), [b, t] = edge(a), y = mix(b, t, y0);
      const rim = Math.min(1, Math.min(k, na - k, j, ny - j) / 2), T = thick(a, y), r = out(a, y) - (inner ? T * (0.6 + 0.4 * rim) : T * 0.4 * (1 - rim));
      v.push(Math.sin(a / D) * r, y, MID + Math.cos(a / D) * r);
      const [p, q] = fiber(a, y, inner); g.push(Math.round(p * 10), Math.round(q * 1000));
    }
    const W = na + 1, H = (ny + 1) * W, quad = (a, b, c, d) => f.push(a, b, c, a, c, d);
    for (let j = 0; j < ny; j += 1) for (let k = 0; k < na; k += 1) { const i = j * W + k; quad(i, i + 1, i + W + 1, i + W); quad(H + i, H + i + W, H + i + W + 1, H + i + 1); }
    for (let k = 0; k < na; k += 1) { quad(k, H + k, H + k + 1, k + 1); const i = ny * W + k; quad(i, i + 1, H + i + 1, H + i); }
    for (let j = 0; j < ny; j += 1) { const i = j * W; quad(i, i + W, H + i + W, H + i); quad(i + na, H + i + na, H + i + W + na, i + W + na); }
    return { v, f, g };
  };
  const mirror = (m) => ({ v: m.v.map((x, i) => (i % 3 ? x : -x)), f: m.f.map((_, i) => m.f[i - (i % 3) + [0, 2, 1][i % 3]]), g: m.g });
  // Measured on this body: the lowest edge of the ribs, and the top of the hip bone with the groin line down to the pubis.
  const margin = curve([[0, 1168], [10, 1140], [22, 1112], [45, 1100], [60, 1075], [70, 1050], [80, 1024], [92, 1010], [125, 1014]]);
  const crest = curve([[0, 806], [8, 808], [25, 819], [45, 850], [62, 893], [70, 913], [80, 938], [92, 953], [110, 957], [125, 953]]);
  /** Where the side muscles turn into the flat tendon in front, as an angle. */
  const seam = curve([[800, 24], [860, 40], [910, 44], [960, 38], [1050, 37], [1120, 36], [1170, 33]]);
  const S = (a) => (a / D) * 128;
  const PARTS = [];
  const add = (key, name, sys, m) => PARTS.push({ id: key, key, name, sys, ...m });

  // The skin, its fat on the inside.
  const cover = sheet({ from: 0, to: 112, edge: (a) => [Math.max(834, crest(a) - 22), 1212], out: outside, thick: () => 5, na: 74, ny: 84, fiber: (a, y, inner) => [0, inner] });
  add("skin left", "Skin and fat", "skin", cover); add("skin right", "Skin and fat", "skin", mirror(cover));
  // The one belly muscle in BodyParts3D. Its fibers run down and in; in front of the seam it is a flat tendon.
  const real = grain(thin(eo, 11000), (x, y, z) => { const a = Math.atan2(x, z - MID) * D, low = step(925, 885, y) * 34; return [S(a) * 0.62 - y * 0.78, 1 - step(-5, 7, a - seam(y) - low)]; });
  add("eo left", "External oblique", "muscle", real); add("eo right", "External oblique", "muscle", mirror(real));
  add("io left", "Internal oblique", "muscle", sheet({ from: (y) => seam(y) + 0.5, to: 118, edge: (a) => [crest(a) + 1, margin(a) + 5], out: (a, y) => wall(a, y) - 5, thick: () => 4.5, fiber: (a, y) => [S(a) * 0.64 + y * 0.77, 1 - step(0, 7, a - seam(y))] }));
  const across = sheet({ from: 0.6, to: 118, edge: (a) => [crest(a) + 2, margin(a) + 12], out: (a, y) => wall(a, y) - 11, thick: () => 3, na: 60, ny: 44, fiber: (a, y) => [y, 1 - step(-2, 8, a - seam(y) - 3)] });
  add("ta left", "Transversus abdominis", "muscle", across); add("ta right", "Transversus abdominis", "muscle", mirror(across));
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

  const K = 0.48 / 480;
  pack("abs", PARTS, (x, y, z) => [x * K, (y - 1000) * K, (z - 120) * K]);
  console.log(PARTS.map((p) => `${p.id}:${p.f.length / 3}`).join(" | "));
}
