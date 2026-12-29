// Packs the spine and the chest with their key parts marked:
// node trunk-bones.mjs <folder of BodyParts3D .obj files> <folder of the HRA .glb files>
// BodyParts3D: (c) The Database Center for Life Science, CC BY 4.0.
// HuBMAP Human Reference Atlas, CC BY 4.0: the female body's own sacrum and coccyx.
import path from "node:path";
import { all, ball, bone, dist, hole, join, mark, moved, P, scan, side, sub, unit } from "./marks.mjs";
import { pack, readGlb, thin, weld } from "./pack.mjs";
import { seen } from "./sides.mjs";
import { TRUNK } from "@/lib/labs/dissection/fit";
import { PLACED } from "@/lib/labs/dissection/placed";
import { toLimb, wholeTrunk } from "@/lib/labs/dissection/whole-arm";
import { TRUNK_BONES } from "@/lib/labs/dissection/regions/trunk-bones";

const ORDER = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"];
const RAW = {}, MARKS = {};
/** A whole bone as a part of its group, a little over it. */
const over = (b, lift = 0.4) => ({ v: b.v.map((x, i) => x + b.n[Math.floor(i / 3)][i % 3] * lift), f: b.f });
const atlas = bone("atlas", 5000), axis = bone("axis", 12000), dens = new Set();
MARKS["cervical dens"] = mark(axis, [-1, 1477, 72], (p) => p[1] > 1465.5 && Math.abs(p[0] + 1) < 9, dens);
MARKS["cervical atlas"] = over(atlas); MARKS["cervical axis"] = all(axis, () => true, dens, 0.3);
RAW.cervical = join([atlas, axis, ...ORDER.slice(2, 7).map((n) => bone(`${n} cervical vertebra`, 3000))]);
RAW.thoracic = join(ORDER.map((n) => bone(`${n} thoracic vertebra`, 3000)));
const one = bone("third lumbar vertebra", 13000), taken = new Set();
RAW.lumbar = join(ORDER.slice(0, 5).map((n) => (n === "third" ? one : bone(`${n} lumbar vertebra`, 3400))));
MARKS["lumbar body"] = mark(one, [-1, 990, 113], (p) => p[2] > 79, taken);
MARKS["lumbar spinous"] = mark(one, [-1, 975, 31], (p) => p[2] < 53 && Math.abs(p[0] + 1) < 8, taken);
MARKS["lumbar transverse"] = join([1, -1].map((s) => mark(one, [-1 + s * 38, 998, 62], (p) => (p[0] + 1) * s > 22 && p[2] < 78, taken)));
MARKS["lumbar foramen"] = hole(one, [-1, 992, 66], 32);
MARKS["lumbar disc"] = scan("intervertebral disk of third lumbar vertebra");
const pieces = { manubrium: bone("manubrium", 5000), body: bone("body of sternum", 6000), xiphoid: bone("xiphoid process", 2500) };
RAW.sternum = join(Object.values(pieces)); for (const [k, b] of Object.entries(pieces)) MARKS[`sternum ${k}`] = over(b);
const ribs = (from, to, tris) => { const l = ["left", "right"].flatMap((s) => ORDER.slice(from, to).map((n) => bone(`${s} ${n} rib`, tris))); return { v: l.flatMap((b) => b.v), f: join(l).f, n: l.flatMap((b) => b.n) }; };
const kinds = { true: ribs(0, 7, 1100), false: ribs(7, 10, 1100), floating: ribs(10, 12, 900) };
const soft = ["left", "right"].flatMap((s) => ORDER.slice(0, 7).map((n) => bone(`${s} ${n} costal cartilage`, 800)));
// The scan has no cartilage for ribs 8 to 10: drawn from the end of each rib up to the cartilage above it.
const mean = (l) => [0, 1, 2].map((k) => l.reduce((a, p) => a + p[k], 0) / l.length), points = (m) => Array.from({ length: m.v.length / 3 }, (_, i) => P(m, i));
for (const [s, way] of [["left", 1], ["right", -1]]) {
  const seventh = points(scan(`${s} seventh costal cartilage`)).filter((p) => Math.abs(p[0] * way - 62) < 5); let to = mean(seventh);
  for (const n of ORDER.slice(7, 10)) {
    const rib = points(scan(`${s} ${n} rib`)), top = Math.max(...rib.map((p) => p[2])), end = mean(rib.filter((p) => p[2] > top - 5)), d = unit(sub(end, mean(rib.filter((p) => dist(p, end) > 18 && dist(p, end) < 28 && p[2] < end[2])))), reach = dist(end, to) * 0.45, c1 = end.map((x, k) => x + d[k] * reach);
    const line = (t) => end.map((x, k) => x * (1 - t) ** 2 + 2 * c1[k] * t * (1 - t) + to[k] * t * t), v = [], f = [], N = 14, R = 22;
    for (let i = 0; i <= R; i += 1) { const t = -0.04 + (i / R) * 1.04, p = line(t), a = unit(sub(line(t + 0.01), line(t - 0.01))), up = unit([0, 1, 0].map((x, k) => x - a[1] * a[k])), out = [a[1] * up[2] - a[2] * up[1], a[2] * up[0] - a[0] * up[2], a[0] * up[1] - a[1] * up[0]], w = 1 - 0.3 * Math.max(0, t); for (let k = 0; k < N; k += 1) { const q = (k / N) * 2 * Math.PI; v.push(...p.map((x, z) => x + (up[z] * Math.cos(q) * 6.6 + out[z] * Math.sin(q) * 4) * w)); } }
    for (let i = 0; i < R; i += 1) for (let k = 0; k < N; k += 1) { const A = i * N + k, B = i * N + ((k + 1) % N); f.push(A, B, B + N, A, B + N, A + N); }
    // Closed at both ends.
    for (const [e, flip] of [[0, true], [R, false]]) { const c = v.length / 3; v.push(...mean(Array.from({ length: N }, (_, k) => v.slice((e * N + k) * 3, (e * N + k) * 3 + 3)))); for (let k = 0; k < N; k += 1) { const A = e * N + k, B = e * N + ((k + 1) % N); f.push(...(flip ? [c, B, A] : [c, A, B])); } }
    let vol = 0; for (let i = 0; i < f.length; i += 3) { const [a, b, c] = f.slice(i, i + 3).map((x) => sub(v.slice(x * 3, x * 3 + 3), end)); vol += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]); }
    if (vol < 0) for (let i = 0; i < f.length; i += 3) [f[i], f[i + 1]] = [f[i + 1], f[i]];
    soft.push(bone({ v, f }, 700)); to = line(0.5);
  }
}
const cartilage = { v: soft.flatMap((b) => b.v), f: join(soft).f, n: soft.flatMap((b) => b.n) };
RAW.ribs = join([...Object.values(kinds), cartilage]); for (const [k, b] of Object.entries(kinds)) MARKS[`ribs ${k}`] = over(b); MARKS["ribs cartilage"] = over(cartilage);

/** The sacrum's front lip at the top: its furthest point forward, near the middle. */
const lip = (b) => { let best = null; for (let i = 0; i < b.n.length; i += 1) { const p = P(b, i); if (Math.abs(p[0]) < 4 && (!best || p[2] > best[2])) best = p; } console.log("promontory", best.map(Math.round)); return mark(b, best, (p) => dist(p, [0, best[1], best[2]]) < 60 && Math.abs(p[0]) < 24 && p[2] > best[2] - 9 && ball(best, 26)(p), new Set()); };
// His sacrum and coccyx are one scan, parted at the waist between them.
const tail = bone("sacrum", 14000), LOW = {
  male: { sacrum: side(tail, (p) => p[1] - 821), coccyx: side(tail, (p) => 821 - p[1]), lip: lip(tail) },
  female: (() => { const l = readGlb(path.join(process.argv[3], "3d-vh-f-pelvis.glb")).filter((m) => /sacrum|coccyx/.test(m.name)).map((m) => [m.name, weld(moved(m, ([x, y, z]) => [x * 1000 + 8, y * 1000 + 862, z * 1000 + 162]), 0.01)]), get = (re) => l.find(([n]) => re.test(n))[1], s = bone(weld(thin(get(/sacrum/), 13000), 0.01), 13000); return { sacrum: s, coccyx: get(/coccyx/), lip: lip(s) }; })(),
};
for (const sex of ["male", "female"]) {
  const whole = wholeTrunk(PLACED[sex]), still = (p) => toLimb(whole, p), place = sex === "male" ? still : (p) => still(TRUNK.to(p)), low = LOW[sex];
  const bones = [...Object.entries(RAW).map(([id, m]) => ({ id, ...moved(m, place) })), { id: "sacrum", ...moved(low.sacrum, still) }, { id: "coccyx", ...moved(low.coccyx, still) }];
  const spots = [...Object.entries(MARKS).map(([id, m]) => ({ id, ...moved(m, place) })), { id: "sacrum promontory", ...moved(low.lip, still) }];
  const parts = [...bones.map((x) => ({ ...x, sys: "bone" })), ...spots.map((x) => ({ ...x, sys: "spot" }))].map((p) => ({ ...p, key: p.id, name: p.id })), K = TRUNK_BONES.scale;
  pack(sex === "male" ? "trunk-bones" : "trunk-bones-f", parts, (x, y, z) => [x * K, y * K, z * K], seen(parts, TRUNK_BONES));
  console.log(parts.map((p) => `${p.id}:${p.f.length / 3}`).join(" | "));
}
