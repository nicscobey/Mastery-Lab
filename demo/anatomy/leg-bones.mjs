// Packs the bones of the hip, leg and foot with their key parts marked:
// node leg-bones.mjs <folder of BodyParts3D .obj files> <folder of the HRA .glb files>
// BodyParts3D: (c) The Database Center for Life Science, CC BY 4.0.
// HuBMAP Human Reference Atlas, CC BY 4.0: the female body's own hip bone.
// Marked as in bones.mjs: on each bone as it was scanned, then moved with it.
import path from "node:path";
import { all, along, ball, bone, both, dist, dot, hole, join, mark, moved, P, side, sphere, step, sub, unit } from "./marks.mjs";
import { pack, readGlb, thin, weld } from "./pack.mjs";
import { seen } from "./sides.mjs";
import { FITS } from "@/lib/labs/dissection/fit";
import { PLACED } from "@/lib/labs/dissection/placed";
import { fromLimb, toLimb, wholeLeg } from "@/lib/labs/dissection/whole-arm";
import { LEG_BONES } from "@/lib/labs/dissection/regions/leg-bones";

/** The point furthest one way at each height: a ridge down a shaft. */
const ridge = (b, from, to, way) => { const l = []; for (let y = from; y <= to; y += 14) { let best = null; for (let i = 0; i < b.n.length; i += 1) { const p = P(b, i); if (Math.abs(p[1] - y) < 7 && (!best || dot(p, way) > dot(best, way))) best = p; } l.push([best[0], y, best[2]]); } return l; };
/** How far a point is inside the outline of a bone seen from the side (z across, y up). */
function outline(b) {
  const pts = b.n.map((_, i) => P(b, i)).map((p) => [p[2], p[1]]).sort((a, c) => a[0] - c[0] || a[1] - c[1]), top = [];
  for (const p of pts) { while (top.length > 1) { const [o, a] = top.slice(-2); if ((a[0] - o[0]) * (p[1] - o[1]) - (a[1] - o[1]) * (p[0] - o[0]) < 0) break; top.pop(); } top.push(p); }
  return (p) => Math.min(...top.slice(1).map((e, i) => { const a = top[i], u = [e[0] - a[0], e[1] - a[1]], t = Math.max(0, Math.min(1, ((p[2] - a[0]) * u[0] + (p[1] - a[1]) * u[1]) / (u[0] ** 2 + u[1] ** 2 || 1))); return Math.hypot(p[2] - a[0] - u[0] * t, p[1] - a[1] - u[1] * t); }));
}
const SETS = { male: {}, female: {} }, HIP = {};
/** A hip bone and its parts. `at`: where things are on this one; `thirds`: parts what the marks leave into the three bones. */
function hip(sex, b, at, thirds) {
  // The socket: the ball that fits what faces its middle.
  let c = at.socket, R = 26; for (let k = 0; k < 6; k += 1) { const fit = sphere(b.n.map((n, i) => [P(b, i), n]).filter(([p, n]) => Math.abs(dist(p, c) - R) < 7 && dot(n, unit(sub(c, p))) > 0.75).map(([p]) => p)); c = fit.c; R = fit.R; }
  console.log(sex, "socket", c.map(Math.round), R.toFixed(1)); HIP[sex] = { c, R };
  const taken = new Set(), edge = outline(b), marks = {}, put = (id, m) => { if (m.f.length < 40) throw new Error("too small: " + id); marks[id] = m; };
  put("foramen", hole(b, at.hole, 45));
  // Facing out: her scan has an inside surface too.
  put("asis", mark(b, at.asis, both(ball(at.asis, 11), (p, n) => dot(n, unit([0.3, -0.3, 0.9])) > -0.1), new Set()));
  // The end of it: on her scan the inside surface is just behind.
  put("spine", mark(b, at.spine, both(ball(at.spine, 11), (p, n) => dot(n, unit([-0.3, 0, -0.95])) > -0.3), new Set()));
  put("symphysis", mark(b, at.symphysis, (p, n) => n[0] < -0.45 && p[0] < at.symphysis[0] + 7 && p[2] > at.symphysis[2] - 26, taken));
  put("tuberosity", mark(b, at.sit, (p, n) => p[1] < at.sit[1] + 21 && p[2] < at.sit[2] + 22 && dot(n, unit([0.25, -0.45, -0.85])) > 0.35, taken));
  { const cup = (p, n) => dist(p, c) < R + 5 && dot(n, unit(sub(c, p))) > 0.3; put("acetabulum", all(b, cup, taken)); b.n.forEach((n, i) => { if (cup(P(b, i), n)) taken.add(i); }); }
  put("crest", mark(b, at.crest, (p) => p[1] > at.asis[1] - 4 && edge(p) < 8, taken));
  for (const [k, m] of Object.entries(thirds((pass) => all(b, pass, taken, 0.25)))) put(k, m);
  SETS[sex].hip = { b, marks };
}
hip("male", bone("left hip bone", 14000), { socket: [87, 812, 79], hole: [40, 789, 83], asis: [130, 890, 137], spine: [51, 822, 40], symphysis: [4, 790, 126], sit: [58, 768, 36], crest: [100, 957, 70] },
  // His three bones are one in the scan: parted level with the middle of the socket, and down through the hole.
  (rest) => { const m = rest(() => true), top = ([, y]) => y - 830, front = ([, y, z]) => z - 79 - (815 - y) * 0.28, low = side(m, (p) => -top(p)); return { ilium: side(m, top), pubis: side(low, front), ischium: side(low, (p) => -front(p)) }; });
{
  const hers = readGlb(path.join(process.argv[3], "3d-vh-f-pelvis.glb")).filter((m) => /compact_bone_L$/.test(m.name)).map((m) => ({ id: /ilium|ischium|pubis/.exec(m.name)[0], ...weld(moved(m, ([x, y, z]) => [x * 1000 + 8, y * 1000 + 862, z * 1000 + 162]), 0.01) }));
  const cells = new Map(), key = (p) => p.map((x) => Math.floor(x / 6)).join(); for (const { id, ...m } of hers) for (let i = 0; i < m.f.length; i += 3) { const [q, w, e] = m.f.slice(i, i + 3).map((x) => P(m, x)), p = q.map((x, k) => (x + w[k] + e[k]) / 3), k = key(p); if (!cells.has(k)) cells.set(k, []); cells.get(k).push([p, id]); }
  const third = (p) => { let d = 1e9, is = null; for (let x = -1; x < 2; x += 1) for (let y = -1; y < 2; y += 1) for (let z = -1; z < 2; z += 1) for (const [q, id] of cells.get(key([p[0] + x * 6, p[1] + y * 6, p[2] + z * 6])) ?? []) { const e = dist(p, q); if (e < d) { d = e; is = id; } } return is; };
  hip("female", bone(weld(thin(join(hers), 16000), 0.01), 16000), { socket: [97, 882, 100], hole: [50, 857, 103], asis: [129, 947, 158], spine: [56, 884, 47], symphysis: [1, 853, 130], sit: [62, 838, 50], crest: [110, 1025, 90] }, (rest) => Object.fromEntries(["ilium", "ischium", "pubis"].map((k) => [k, rest((p) => third(p) === k)])));
}
const RAW = {}, MARKS = [];
const add = (id, name, tris, parts) => { const b = bone(name, tris), taken = new Set(); RAW[id] = b; for (const [part, seed, pass] of parts(b)) MARKS.push({ id: `${id} ${part}`, of: id, ...mark(b, seed, pass, taken) }); };
let ballOf;
add("femur", "left femur", 16000, (b) => {
  const { c, R } = (ballOf = sphere(b.n.map((_, i) => P(b, i)).filter((p) => dist(p, [87, 812, 79]) < 26 && p[0] < 92))); console.log("head of the femur", c.map(Math.round), R.toFixed(1));
  const u = unit(sub([124, 776, 74], c)), t = (p) => dot(sub(p, c), u), off = (p) => Math.sqrt(Math.max(0, dist(p, c) ** 2 - t(p) ** 2));
  return [
    ["head", [87, 834, 79], (p) => dist(p, c) < R + 1.8 && t(p) < R * 0.62],
    ["neck", [105, 797, 90], (p) => t(p) > R * 0.72 && t(p) < 39 && (off(p) < 19 || p[1] < c[1] + u[1] * t(p))],
    ["greater", [148, 790, 68], (p) => p[0] > 121 && p[1] > 768 && t(p) > 30],
    ["lesser", [94, 745, 64], ball([94, 745, 64], 13)],
    ["line", ridge(b, 590, 600, [0, 0, -1])[0], both(along(ridge(b, 490, 700, [0, 0, -1]), 4.5), (p, n) => n[2] < 0)],
    ["medial", [48, 370, 75], (p) => p[0] < 65 && p[1] < 396 + Math.max(0, 66 - p[2]) && p[2] < 101],
    ["lateral", [96, 374, 75], (p) => p[0] > 77 && p[1] < 396 + Math.max(0, 66 - p[2]) && p[2] < 101],
    ["inner", [33, 403, 76], ball([34, 403, 76], 11)],
    ["outer", [113, 401, 74], ball([112, 401, 74], 11)],
  ];
});
add("patella", "left patella", 6000, () => []);
add("tibia", "left tibia", 14000, (b) => [
  ["tuberosity", [88, 338, 113], ball([88, 338, 110], 13)],
  ["malleolus", [54, -4, 78], (p) => p[0] < 60 && p[1] < 13],
  ["medial", [40, 356, 75], (p) => p[0] < 67 && p[1] > 350],
  ["lateral", [100, 362, 80], (p) => p[0] > 76 && p[1] > 350],
  ["border", ridge(b, 220, 222, [0, 0, 1])[0], both(along(ridge(b, 110, 316, [0, 0, 1]), 4.5), (p, n) => n[2] > 0)],
]);
add("fibula", "left fibula", 12000, () => [
  ["malleolus", [97, -20, 62], (p) => p[1] < 9],
  ["head", [112, 356, 63], (p) => p[1] > 335],
]);
const TARSALS = { talus: ["left talus"], calcaneus: ["left calcaneus"], navicular: ["navicular bone of left foot"], cuboid: ["left cuboid bone"], cuneiforms: ["medial", "intermediate", "lateral"].map((x) => `left ${x} cuneiform bone`) };
const small = (l, tris) => { const got = l.map((n) => bone(n, tris)); return { v: got.flatMap((b) => b.v), f: join(got).f, n: got.flatMap((b) => b.n) }; };
const lifted = (b) => ({ v: b.v.map((x, i) => x + b.n[Math.floor(i / 3)][i % 3] * 0.35), f: b.f });
const tarsals = Object.entries(TARSALS).map(([id, l]) => [id, small(l, id === "talus" || id === "calcaneus" ? 5000 : 2600)]);
RAW.tarsals = join(tarsals.map(([, b]) => b));
// One whole bone of the group is a part of it.
for (const [id, b] of tarsals) MARKS.push({ id: `tarsals ${id}`, of: "tarsals", ...lifted(b) });
for (const x of ["medial", "intermediate", "lateral"]) MARKS.push({ id: `tarsals ${x}`, of: "tarsals", ...lifted(small([`left ${x} cuneiform bone`], 2600)) });
RAW.metatarsals = small(["first", "second", "third", "fourth", "fifth"].map((x) => `left ${x} metatarsal bone`), 3000);
RAW.toes = small([...["big", "second", "third", "fourth", "little"].flatMap((t) => ["proximal", ...(t === "big" ? [] : ["middle"]), "distal"].map((x) => `${x} phalanx of left ${t} toe`))], 1000);

for (const sex of ["male", "female"]) {
  const lies = PLACED[sex], whole = wholeLeg(lies), upper = (id) => /femur|patella/.test(id);
  const fitted = (id) => (p) => { const k = upper(id) ? "thigh" : "leg"; return fromLimb(lies[k], FITS[k].to(toLimb(PLACED.male[k], p))); };
  // His legs lie as they were scanned. Her femur and shin have her proportions, and the top of the femur leans to meet her own hip socket.
  const lean = sub(HIP.female.c, fitted("femur")(ballOf.c)); if (sex === "female") console.log("her femur leans", lean.map((x) => x.toFixed(1)));
  const place = (id) => (p) => { if (sex === "male") return toLimb(whole, p); const q = fitted(id)(p), t = id === "femur" ? step(420, 800, p[1]) : 0; return toLimb(whole, q.map((x, k) => x + lean[k] * t)); };
  const { b, marks } = SETS[sex].hip, still = (p) => toLimb(whole, p);
  const bones = [{ id: "hip", ...moved(b, still) }, ...Object.entries(RAW).map(([id, m]) => ({ id, ...moved(m, place(id)) }))];
  const spots = [...Object.entries(marks).map(([id, m]) => ({ id: `hip ${id}`, ...moved(m, still) })), ...MARKS.map((m) => ({ id: m.id, ...moved(m, place(m.of)) }))];
  const parts = [...bones.map((x) => ({ ...x, sys: "bone" })), ...spots.map((x) => ({ ...x, sys: "spot" }))].map((p) => ({ ...p, key: p.id, name: p.id })), K = LEG_BONES.scale;
  pack(sex === "male" ? "leg-bones" : "leg-bones-f", parts, (x, y, z) => [x * K, y * K, z * K], seen(parts, LEG_BONES));
  console.log(parts.map((p) => `${p.id}:${p.f.length / 3}`).join(" | "));
}
