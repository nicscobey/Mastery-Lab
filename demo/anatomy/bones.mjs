// Packs a set of bones with their key parts marked: node bones.mjs <folder of BodyParts3D .obj files>
// BodyParts3D: (c) The Database Center for Life Science, CC BY 4.0.
// Run it after regions.mjs: the hand comes from the forearm's own files, where
// it has already been laid flat, and the arms lie as placed.ts says.
// Every key part is marked on the bone as it was scanned, in the scan's own
// millimeters (x: the body's left, y: up, z: forward), then moved with it.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { along, ball, bone, both, dist, dot, facing, join, mark, moved, P, scan, sphere, step, sub, unit } from "./marks.mjs";
import { pack, weld } from "./pack.mjs";
import { seen } from "./sides.mjs";
import { FITS } from "@/lib/labs/dissection/fit";
import { PLACED } from "@/lib/labs/dissection/placed";
import { fromLimb, toLimb, wholeArm } from "@/lib/labs/dissection/whole-arm";
import { ARM_BONES } from "@/lib/labs/dissection/regions/arm-bones";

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
  const { c, R } = sphere(b.n.map((_, i) => P(b, i)).filter((p) => dist(p, [140, 1315, 76]) < 17)); console.log("head of the humerus", c.map(Math.round), R.toFixed(1));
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

/** Which wrist bone each piece is: the eight lie as far from each other as the named scans do, however the hand is held. */
const CARPALS = { scaphoid: "scaphoid", lunate: "lunate", triquetrum: "triquetral", pisiform: "pisiform", trapezium: "trapezium", trapezoid: "trapezoid", capitate: "capitate", hamate: "hamate" };
function named(pieces) {
  const middle = (m) => [0, 1, 2].map((k) => { let lo = Infinity, hi = -Infinity; for (let i = k; i < m.v.length; i += 3) { lo = Math.min(lo, m.v[i]); hi = Math.max(hi, m.v[i]); } return (lo + hi) / 2; });
  const apart = (l) => { const d = l.map((a) => l.map((b) => dist(a, b))), s = d.flat().reduce((x, y) => x + y, 0) / 56; return d.map((r) => r.map((x) => x / s)); };
  const A = apart(Object.values(CARPALS).map((n) => middle(scan(`left ${n}`)))), B = apart(pieces.map(middle)), best = [];
  const go = (at, cost) => { if (at.length === 8) { best.push([cost, at]); return; } for (let j = 0; j < 8; j += 1) if (!at.includes(j)) go([...at, j], cost + at.reduce((s, x, i) => s + (A[i][at.length] - B[x][j]) ** 2, 0)); };
  go([], 0); best.sort((a, b) => a[0] - b[0]);
  console.log("wrist bones: off by", best[0][0].toFixed(3), "and the next best", best[1][0].toFixed(3));
  if (best[0][0] * 4 > best[1][0]) throw new Error("can't tell the wrist bones apart");
  return Object.keys(CARPALS).map((id, i) => ({ id, ...pieces[best[0][1][i]] }));
}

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
  // A wrist bone is a part of its group, whole, as the tarsals are.
  for (const c of named(groups.carpals)) { const b = bone({ v: c.v, f: c.f }, c.f.length / 3); marks.push({ id: `carpals ${c.id}`, ...moved({ v: b.v.map((x, i) => x + b.n[Math.floor(i / 3)][i % 3] * 0.35), f: b.f }, (p) => toLimb(whole, fromLimb(lies.forearm, p))) }); }
  const parts = [...bones.map((b) => ({ ...b, sys: "bone" })), ...marks.map((m) => ({ ...m, sys: "spot" }))].map((p) => ({ ...p, key: p.id, name: p.id })), K = ARM_BONES.scale;
  pack(sex === "male" ? "arm-bones" : "arm-bones-f", parts, (x, y, z) => [x * K, y * K, z * K], seen(parts, ARM_BONES));
  console.log(parts.map((p) => `${p.id}:${p.f.length / 3}`).join(" | "));
}
/** 8 wrist bones, 5 in the palm, 14 in the fingers and thumb. */
function HANDS(l) {
  const s = [...l].sort((a, b) => b.mid - a.mid), carpals = s.slice(0, 8), rest = s.slice(8), metacarpals = [...rest].sort((a, b) => b.mid - a.mid).filter((b) => b.long > 30).slice(0, 5), phalanges = rest.filter((b) => !metacarpals.includes(b));
  if (l.length !== 27) throw new Error(`27 bones in a hand, not ${l.length}`);
  return { carpals, metacarpals, phalanges };
}
