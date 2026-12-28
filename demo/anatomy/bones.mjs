// Packs a set of bones with their key parts marked: node bones.mjs <folder of BodyParts3D .obj files>
// BodyParts3D: (c) The Database Center for Life Science, CC BY 4.0.
// Run it after regions.mjs: the hand comes from the forearm's own files, where
// it has already been laid flat, and the arms lie as placed.ts says.
// Every key part is marked on the bone as it was scanned, in the scan's own
// millimeters (x: the body's left, y: up, z: forward), then moved with it.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { pack, readObj, thin, weld } from "./pack.mjs";
import { FITS } from "@/lib/labs/dissection/fit";
import { PLACED } from "@/lib/labs/dissection/placed";
import { fromLimb, toLimb, wholeArm } from "@/lib/labs/dissection/whole-arm";
import { ARM_BONES } from "@/lib/labs/dissection/regions/arm-bones";

const objs = process.argv[2], files = new Map();
for (const f of readdirSync(objs).filter((x) => x.endsWith(".obj"))) { const n = /# English name : (.*)/.exec(readFileSync(path.join(objs, f), "utf8").slice(0, 2000))?.[1]?.trim().toLowerCase(); if (n) files.set(n, path.join(objs, f)); }
const P = (m, i) => [m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]], sub = (a, b) => a.map((x, k) => x - b[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(...a), unit = (a) => a.map((x) => x / (len(a) || 1)), dist = (a, b) => len(sub(a, b));

/** Smoothed: every triangle in four, and the corners eased (Loop's rule). The scans of the small bones are coarse. */
function smooth(m) {
  const key = (a, b) => (a < b ? a * 1e6 + b : b * 1e6 + a), by = Array.from({ length: m.v.length / 3 }, () => new Set()), across = new Map(), v = [], f = [], mid = new Map();
  for (let i = 0; i < m.f.length; i += 3) for (let k = 0; k < 3; k += 1) { const a = m.f[i + k], b = m.f[i + ((k + 1) % 3)], c = m.f[i + ((k + 2) % 3)], e = key(a, b); by[a].add(b); by[b].add(a); across.set(e, [...(across.get(e) ?? []), c]); }
  by.forEach((s, i) => { const n = s.size, w = n === 3 ? 3 / 16 : 3 / (8 * n), p = P(m, i), q = [0, 0, 0]; for (const j of s) P(m, j).forEach((x, k) => { q[k] += x * w; }); v.push(...p.map((x, k) => x * (1 - n * w) + q[k])); });
  const half = (a, b) => { const e = key(a, b); if (!mid.has(e)) { mid.set(e, v.length / 3); const o = across.get(e), A = P(m, a), B = P(m, b); v.push(...(o.length === 2 ? A.map((x, k) => (3 * (x + B[k]) + P(m, o[0])[k] + P(m, o[1])[k]) / 8) : A.map((x, k) => (x + B[k]) / 2))); } return mid.get(e); };
  for (let i = 0; i < m.f.length; i += 3) { const [a, b, c] = m.f.slice(i, i + 3), x = half(a, b), y = half(b, c), z = half(c, a); f.push(a, x, z, x, b, y, z, y, c, x, y, z); }
  return { v, f };
}
/** A bone as scanned, with what's needed to mark places on it: its neighbors and which way it faces at each point. */
function bone(name, tris) {
  let m = weld(readObj(files.get(name)), 0.01);
  if (m.f.length / 3 > tris) m = weld(thin(m, tris), 0.01);
  while (m.f.length / 3 < tris / 3) m = smooth(m);
  const n = Array.from({ length: m.v.length / 3 }, () => [0, 0, 0]), to = n.map(() => new Set());
  for (let i = 0; i < m.f.length; i += 3) { const t = m.f.slice(i, i + 3), [a, b, c] = t.map((j) => P(m, j)), u = sub(b, a), w = sub(c, a), x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; t.forEach((j, k) => { x.forEach((q, r) => { n[j][r] += q; }); to[j].add(t[(k + 1) % 3]).add(t[(k + 2) % 3]); }); }
  return { ...m, n: n.map(unit), to };
}
/** The piece of a bone round `seed` that passes, as one connected patch, lifted a little off it. */
function mark(b, seed, pass, taken, lift = 0.45) {
  let start = -1, d = 1e9; for (let i = 0; i < b.n.length; i += 1) { const q = P(b, i), e = dist(q, seed); if (e < d && !taken.has(i) && pass(q, b.n[i])) { d = e; start = i; } }
  if (start < 0) throw new Error("nothing at " + seed);
  const is = new Set([start]), todo = [start];
  while (todo.length) for (const j of b.to[todo.pop()]) if (!is.has(j) && !taken.has(j) && pass(P(b, j), b.n[j])) { is.add(j); todo.push(j); }
  const at = new Map(), v = [], f = [];
  for (let i = 0; i < b.f.length; i += 3) { const t = b.f.slice(i, i + 3); if (!t.every((j) => is.has(j))) continue; for (const j of t) { if (!at.has(j)) { at.set(j, v.length / 3); P(b, j).forEach((x, k) => v.push(x + b.n[j][k] * lift)); } f.push(at.get(j)); } }
  for (const j of is) taken.add(j);
  // Its edge is eased along itself: the triangles of a scan would leave it jagged.
  const seen = new Map(), next = new Map(); for (let i = 0; i < f.length; i += 3) for (let k = 0; k < 3; k += 1) { const a = f[i + k], c = f[i + ((k + 1) % 3)], e = a < c ? `${a},${c}` : `${c},${a}`; seen.set(e, seen.has(e) ? null : [a, c]); }
  for (const e of seen.values()) if (e) for (const [a, c] of [e, [e[1], e[0]]]) next.set(a, [...(next.get(a) ?? []), c]);
  for (let round = 0; round < 8; round += 1) { const was = v.slice(); for (const [i, l] of next) if (l.length === 2) for (let k = 0; k < 3; k += 1) v[i * 3 + k] = was[i * 3 + k] * 0.5 + (was[l[0] * 3 + k] + was[l[1] * 3 + k]) * 0.25; }
  if (f.length < 30) throw new Error("too small at " + seed);
  return { v, f };
}
const ball = (c, r) => (p) => dist(p, c) < r;
/** Along a line of points. */
const along = (pts, r) => (p) => pts.slice(1).some((b, i) => { const a = pts[i], u = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), u) / dot(u, u))); return dist(p, a.map((x, k) => x + u[k] * t)) < r; });
/** Facing about the same way as the bone does round a point. */
const facing = (b, c, r, least) => { const u = facing.of(b, c, r); return (p, n) => dot(n, u) > least; };
facing.of = (b, c, r) => { const s = [0, 0, 0]; b.n.forEach((n, i) => { if (dist(P(b, i), c) < r) n.forEach((x, k) => { s[k] += x; }); }); return unit(s); };
const both = (...l) => (p, n) => l.every((x) => x(p, n));

/** How the arm was held when it was scanned (as in regions.mjs). */
const WAS = { arm: { at: [192, 1165, 74], tilt: 0.187, pitch: 0 }, forearm: { at: [235, 925, 92], tilt: 0.1776, pitch: 0.2154 } };
const RAW = {}, MARKS = [];
const add = (id, name, tris, parts) => { const b = bone(name, tris), taken = new Set(); RAW[id] = b; for (const [part, seed, pass] of parts(b)) { const m = mark(b, seed, pass, taken); MARKS.push({ id: `${id} ${part}`, of: id, ...m }); } };

add("clavicle", "left clavicle", 5000, () => [
  ["sternal", [14, 1322, 140], (p) => p[0] < 24],
  ["acromial", [140, 1345, 66], (p) => p[0] > 126],
]);
add("scapula", "left scapula", 16000, (b) => [
  ["glenoid", [141, 1303, 67], both(ball([141, 1303, 67], 24), facing(b, [141, 1303, 67], 8, 0.62))],
  ["coracoid", [135, 1325, 101], (p) => p[2] > 79 && p[1] > 1311 && dist(p, [131, 1324, 94]) < 26],
  ["acromion", [150, 1340, 40], along([[138, 1335, 33], [158, 1343, 52], [160, 1343, 62]], 21)],
  ["spine", [110, 1317, 16], along([[128, 1328, 26], [93, 1308, 8], [70, 1302, 9]], 8.5)],
  ["inferior", [96, 1190, 8], (p) => p[1] < 1206],
  ["subscapular", [104, 1260, 23], both((p) => p[1] < 1312, facing(b, [104, 1260, 23], 14, 0.72))],
  ["supraspinous", [82, 1317, 27], (p, n) => p[1] > 1308 && p[0] < 112 && n[2] < 0.1 && n[1] > -0.4],
  ["infraspinous", [85, 1262, 10], both((p) => p[1] < 1304, facing(b, [90, 1262, 10], 14, 0.72))],
]);
add("humerus", "left humerus", 15000, (b) => {
  // The head is a ball: the ball that fits the points round its middle best.
  const near = b.n.map((_, i) => P(b, i)).filter((p) => dist(p, [140, 1315, 76]) < 17), A = Array.from({ length: 4 }, () => [0, 0, 0, 0, 0]);
  for (const p of near) { const r = [...p.map((x) => 2 * x), 1, dot(p, p)]; for (let i = 0; i < 4; i += 1) for (let j = 0; j < 5; j += 1) A[i][j] += r[i] * r[j]; }
  for (let i = 0; i < 4; i += 1) { let k = i; for (let j = i; j < 4; j += 1) if (Math.abs(A[j][i]) > Math.abs(A[k][i])) k = j; [A[i], A[k]] = [A[k], A[i]]; for (let j = 0; j < 4; j += 1) if (j !== i) { const q = A[j][i] / A[i][i]; for (let c = i; c < 5; c += 1) A[j][c] -= q * A[i][c]; } }
  const s = A.map((r, i) => r[4] / r[i]), c = s.slice(0, 3), R = Math.sqrt(s[3] + dot(c, c)); console.log("head of the humerus", c.map(Math.round), R.toFixed(1));
  const old = packed("arm").get("at tuberosity"), spot = []; for (let i = 0; i < old.v.length; i += 3) spot.push(fromLimb(WAS.arm, old.v.slice(i, i + 3)));
  const mid = [0, 1, 2].map((k) => spot.reduce((t, p) => t + p[k], 0) / spot.length); console.log("deltoid tuberosity", mid.map(Math.round));
  const way = facing.of(b, mid, 14);
  return [
    ["head", [140, 1315, 76], (p, n) => Math.abs(dist(p, c) - R) < 3 && dot(n, unit(sub(p, c))) > 0.88 && p[1] > 1306 + Math.max(0, (p[2] - 78) * 0.5, (66 - p[2]) * 0.3)],
    ["greater", [188, 1323, 78], (p) => p[0] > 179 && p[1] > 1306],
    ["lesser", [170, 1316, 98], both(ball([168, 1314, 97], 12), (p) => p[2] > 88)],
    ["deltoid", mid, (p, n) => ((p[1] - mid[1]) / 25) ** 2 + (((p[0] - mid[0]) * way[2] - (p[2] - mid[2]) * way[0]) / 8) ** 2 < 1 && dot(n, way) > 0.2],
    ["medial", [183, 1049, 68], (p) => p[0] < 194 && p[1] < 1062],
    ["fossa", [211, 1056, 63], both(ball([211, 1057, 62], 12), (p) => p[2] < 72)],
    ["trochlea", [206, 1043, 82], (p) => p[0] > 194.5 && p[0] < 219.5 && p[1] < 1052],
    ["capitulum", [232, 1046, 77], (p, n) => p[0] > 219 && dist(p, [230, 1046, 70]) < 13.5 && n[2] - n[1] * 0.6 > 0.25],
    ["lateral", [239, 1052, 66], (p) => p[0] > 231 && p[1] < 1062],
  ];
});
add("radius", "left radius", 12000, (b) => [
  ["head", [231, 1032, 76], (p) => p[1] > 1025],
  ["tuberosity", [228, 1001, 84], both(ball([228, 1001, 84], 14), facing(b, [228, 1001, 84], 5, 0.55))],
  ["styloid", [276, 811, 121], (p) => p[1] < 826 && p[0] > 266],
]);
add("ulna", "left ulna", 12000, () => {
  // The notch goes round the trochlea: it's what faces the middle of that.
  const c = [209, 1041, 71], inside = (p, n) => p[1] > 1022 && dist([0, p[1], p[2]], [0, c[1], c[2]]) < 19 && dot(n, unit([0, c[1] - p[1], c[2] - p[2]])) > 0.55;
  return [
    ["notch", [208, 1034, 61], inside],
    ["olecranon", [209, 1040, 46], (p) => p[1] > 1027 && p[2] < 68],
    ["coronoid", [212, 1031, 82], (p) => p[1] > 1016 && p[2] > 73],
    ["styloid", [236, 810, 115], (p) => dist(p, [236, 809, 115]) < 9],
  ];
});

/** A packed region's parts, in its own millimeters. */
function packed(file) {
  const all = gunzipSync(readFileSync(new URL(`../../public/labs/dissection/${file}.bin`, import.meta.url))), n = all.readUInt32LE(0), j = JSON.parse(all.subarray(4, 4 + n)), b = all.buffer.slice(all.byteOffset + 4 + n, all.byteOffset + all.length);
  return new Map(j.parts.map((p) => [p.id, { v: Array.from(new Int16Array(b, p.v[0] * 6, p.v[1] * 3), (x) => (x * j.step * 1000) / 0.95), f: [...new Uint16Array(b, j.indexAt + p.i[0] * 2, p.i[1])] }]));
}
/** The hand, bone by bone, sorted into its three groups. */
function hand(file) {
  const m = packed(file), whole = [m.get("hand"), m.get("fingers"), m.get("tips")].flatMap(({ v, f }) => {
    const w = weld({ v, f }, 0.02), up = Array.from({ length: w.v.length / 3 }, (_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    for (let i = 0; i < w.f.length; i += 3) { up[root(w.f[i])] = root(w.f[i + 1]); up[root(w.f[i])] = root(w.f[i + 2]); }
    const by = new Map(); for (let i = 0; i < w.f.length; i += 3) { const r = root(w.f[i]); if (!by.has(r)) by.set(r, []); by.get(r).push(...w.f.slice(i, i + 3)); }
    return [...by.values()].map((t) => { const at = new Map(), v = [], f = []; for (const i of t) { if (!at.has(i)) { at.set(i, v.length / 3); v.push(...P(w, i)); } f.push(at.get(i)); } return { v, f, long: Math.max(...v.filter((_, i) => i % 3 === 1)) - Math.min(...v.filter((_, i) => i % 3 === 1)), mid: v.filter((_, i) => i % 3 === 1).reduce((a, b) => a + b, 0) / (v.length / 3) }; });
  }).filter((b) => b.f.length > 60);
  return whole;
}
if (process.argv[3] === "hand") { for (const f of ["forearm", "forearm-f"]) console.log(f, hand(f).map((b) => `${Math.round(b.mid)}/${Math.round(b.long)}/${b.f.length / 3}`).join(" ")); process.exit(); }

const join = (l) => { const v = [], f = []; for (const m of l) { const at = v.length / 3; for (const x of m.v) v.push(x); for (const i of m.f) f.push(i + at); } return { v, f }; };
const step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, moved = (m, fn) => { const v = []; for (let i = 0; i < m.v.length; i += 3) v.push(...fn(m.v.slice(i, i + 3))); return { v, f: m.f }; };
for (const sex of ["male", "female"]) {
  const lies = PLACED[sex], whole = wholeArm(lies), half = (id) => (/radius|ulna/.test(id) ? "forearm" : "arm");
  // His bones are only moved. Hers have her own proportions (fit.ts), and near the elbow each half follows the other, as in regions.mjs.
  const place = (id) => (p) => {
    const mine = half(id), other = mine === "arm" ? "forearm" : "arm", q = toLimb(WAS[mine], p);
    if (sex === "male") return toLimb(whole, fromLimb(lies[mine], q));
    const a = fromLimb(lies[mine], FITS[mine].to(q)), male = fromLimb(PLACED.male[mine], q), o = toLimb(PLACED.male[other], male), h = mine === "arm" ? o[1] : q[1], t = mine === "arm" ? (q[1] > -60 ? 0 : step(153, 83, h)) : q[1] < 70 ? 0 : step(83, 153, h);
    const b = t ? fromLimb(lies[other], FITS[other].to(o)) : a;
    return toLimb(whole, a.map((x, k) => x + (b[k] - x) * t));
  };
  const bones = Object.entries(RAW).map(([id, b]) => ({ id, ...moved(b, place(id)) }));
  const pieces = hand(sex === "male" ? "forearm" : "forearm-f"), groups = HANDS(pieces);
  for (const [id, l] of Object.entries(groups)) bones.push({ id, ...moved(join(l), (p) => toLimb(whole, fromLimb(lies.forearm, p))) });
  const marks = MARKS.map((m) => ({ id: m.id, ...moved(m, place(m.of)) }));
  const parts = [...bones.map((b) => ({ ...b, sys: "bone" })), ...marks.map((m) => ({ ...m, sys: "spot" }))].map((p) => ({ ...p, key: p.id, name: p.id })), K = ARM_BONES.scale;
  pack(sex === "male" ? "arm-bones" : "arm-bones-f", parts, (x, y, z) => [x * K, y * K, z * K]);
  console.log(parts.map((p) => `${p.id}:${p.f.length / 3}`).join(" | "));
}
/** 8 wrist bones, 5 in the palm, 14 in the fingers and thumb. */
function HANDS(l) {
  const s = [...l].sort((a, b) => b.mid - a.mid), carpals = s.slice(0, 8), rest = s.slice(8), metacarpals = [...rest].sort((a, b) => b.mid - a.mid).filter((b) => b.long > 30).slice(0, 5), phalanges = rest.filter((b) => !metacarpals.includes(b));
  if (l.length !== 27) throw new Error(`27 bones in a hand, not ${l.length}`);
  return { carpals, metacarpals, phalanges };
}
