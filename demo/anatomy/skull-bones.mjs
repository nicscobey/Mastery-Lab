// Packs the skull with its key parts marked:
// node skull-bones.mjs <folder of BodyParts3D .obj files>
// BodyParts3D: (c) The Database Center for Life Science, CC BY 4.0.
import { all, along, bone, dist, dot, fine, hole, join, mark, moved, P, side, sub, unit } from "./marks.mjs";
import { pack } from "./pack.mjs";
import { seen } from "./sides.mjs";
import { HEAD } from "@/lib/labs/dissection/fit";
import { PLACED } from "@/lib/labs/dissection/placed";
import { toLimb, wholeHead } from "@/lib/labs/dissection/whole-arm";
import { SKULL_BONES } from "@/lib/labs/dissection/regions/skull-bones";

const SIDES = ["left", "right"], MARKS = {}, two = (name, tris) => SIDES.map((s) => bone(`${s} ${name}`, tris));
const RAW = { frontal: bone("frontal bone", 14600), occipital: bone("occipital bone", 12500), sphenoid: bone("sphenoid bone", 8200), ethmoid: bone("ethmoid", 9000), mandible: bone("mandible", 5600) };
const parietal = two("parietal bone", 13300), temporal = two("temporal bone", 5000), maxilla = two("maxilla", 5200);
const teeth = (row) => SIDES.flatMap((s) => ["central secondary incisor", "lateral secondary incisor", "secondary canine", "first secondary premolar", "second secondary premolar", "first secondary molar", "second secondary molar"].map((t) => bone(`${s} ${row} ${t} tooth`, 500)));

// The marks are cut from finer copies; the bones themselves stay as scanned.
const F = { frontal: fine(RAW.frontal, 2), occipital: fine(RAW.occipital, 2), mandible: fine(RAW.mandible, 2), parietal: parietal.map((b) => fine(b, 2.4)), temporal: temporal.map((b) => fine(b, 2)), maxilla: maxilla.map((b) => fine(b, 2)) };
/** A bone's seam with others: a band of even width along them, on the outside of the skull. */
const seam = (b, others, r, middle = [-1, 1535, 80]) => {
  const at = new Map(), G = 6, key = (p) => p.map((x) => Math.floor(x / G)).join();
  for (const o of others) for (let i = 0; i < o.v.length / 3; i += 1) { const p = P(o, i), k = key(p); at.set(k, [...(at.get(k) ?? []), p]); }
  const off = (p) => { const c = p.map((x) => Math.floor(x / G)); let d = G; for (let x = -1; x < 2; x += 1) for (let y = -1; y < 2; y += 1) for (let z = -1; z < 2; z += 1) for (const q of at.get([c[0] + x, c[1] + y, c[2] + z].join()) ?? []) d = Math.min(d, dist(p, q)); return d; };
  const near = all(b, (p, n) => dot(n, unit(sub(p, middle))) > 0.35 && off(p) < r + 2, new Set(), 0.4);
  return side(near, (p) => r - off(p));
};
MARKS["frontal coronal"] = seam(F.frontal, F.parietal, 2.6);
MARKS["parietal sagittal"] = join([seam(F.parietal[0], [F.parietal[1]], 1.7), seam(F.parietal[1], [F.parietal[0]], 1.7)]);
MARKS["temporal squamous"] = join(F.temporal.map((t, i) => seam(t, [F.parietal[i]], 2.8, [i ? 30 : -32, 1520, 84])));
MARKS["occipital lambdoid"] = seam(F.occipital, F.parietal, 2.6);

const taken = new Set(), pair = (f) => join([1, -1].map((s) => f((x, y, z) => [-1 + s * (x + 1), y, z], (p) => (p[0] + 1) * s - 1, s > 0 ? 0 : 1)));
MARKS["frontal socket"] = pair((at, x) => mark(F.frontal, at(30, 1541, 150), (p, n) => n[1] < -0.35 && x(p) > 12 && x(p) < 50 && p[1] > 1525, taken));
MARKS["frontal sinus"] = mark(F.frontal, [-1, 1541, 177], (p, n) => n[2] > 0.3 && ((p[0] + 1) / 17) ** 2 + ((p[1] - 1542) / 8) ** 2 < 1, taken);
MARKS["temporal arch"] = pair((at, x, i) => mark(F.temporal[i], at(62, 1505, 120), along([at(60, 1504, 137), at(62, 1503, 120), at(63, 1507, 104)], 8), new Set()));
MARKS["temporal mastoid"] = pair((at, x, i) => mark(F.temporal[i], at(56, 1492, 64), (p, n) => p[1] < 1502 - (70 - p[2]) * 0.12 && p[2] < 76 && p[2] > 48 && x(p) > 41 && (n[0] * (i ? -1 : 1) > 0.05 || n[1] < -0.3), new Set()));
MARKS["temporal canal"] = pair((at, x, i) => mark(F.temporal[i], at(54, 1503, 83), (p) => Math.hypot(p[2] - 83, p[1] - 1503.5) < 7 && x(p) > 40, new Set()));
MARKS["temporal styloid"] = pair((at, x, i) => mark(F.temporal[i], at(41, 1478, 88), (p) => p[1] < 1492 && along([at(41, 1474, 89), at(42, 1493, 84)], 7)(p), new Set()));
const base = new Set();
MARKS["occipital condyles"] = pair((at, x) => { let low = null; for (let i = 0; i < F.occipital.n.length; i += 1) { const p = P(F.occipital, i); if (x(p) > 12 && x(p) < 30 && p[2] > 58 && p[2] < 82 && (!low || p[1] < low[1])) low = p; } return mark(F.occipital, low, (p, n) => n[1] < -0.15 && p[1] < low[1] + 6 && dist(p, low) < 15 && x(p) > 13, base); });
MARKS["occipital foramen"] = hole(RAW.occipital, [-0.5, 1484, 59.5], 27);
MARKS["maxilla sinus"] = pair((at, x, i) => mark(F.maxilla[i], at(26, 1487, 160), (p, n) => n[2] > 0.05 && Math.hypot((x(p) - 26) / 11, (p[1] - 1486) / 9) < 1 && p[2] > 140, new Set()));
const jaw = new Set();
MARKS["mandible condyle"] = pair((at, x) => mark(F.mandible, at(48, 1505, 95), (p) => p[1] > 1495 && p[2] < 106 && x(p) > 20, jaw));
MARKS["mandible coronoid"] = pair((at, x) => mark(F.mandible, at(45, 1494, 135), (p) => p[1] > 1483 && p[2] > 122 && x(p) > 20, jaw));

RAW.parietal = join(parietal); RAW.temporal = join(temporal); RAW.zygomatic = join(two("zygomatic bone", 2400)); RAW.nasal = join(two("nasal bone", 900));
RAW.lacrimal = join(two("lacrimal bone", 900)); RAW.palatine = join(two("palatine bone", 2400)); RAW.vomer = bone("vomer", 1800); RAW.conchae = join(two("inferior nasal concha", 1600)); RAW.hyoid = bone("hyoid bone", 3000);
RAW.maxilla = join([...maxilla, ...teeth("upper")]); RAW.mandible = join([RAW.mandible, ...teeth("lower")]);

for (const sex of ["male", "female"]) {
  const whole = wholeHead(PLACED[sex]), place = (p) => toLimb(whole, sex === "male" ? p : HEAD.to(p)), K = SKULL_BONES.scale;
  const parts = [...SKULL_BONES.set.map(({ id }) => ({ id, ...moved(RAW[id], place), sys: "bone" })), ...Object.entries(MARKS).map(([id, m]) => ({ id, ...moved(m, place), sys: "spot" }))].map((p) => ({ ...p, key: p.id, name: p.id }));
  pack(sex === "male" ? "skull-bones" : "skull-bones-f", parts, (x, y, z) => [x * K, y * K, z * K], seen(parts, SKULL_BONES));
  console.log(parts.map((p) => `${p.id}:${p.f.length / 3}`).join(" | "));
}
