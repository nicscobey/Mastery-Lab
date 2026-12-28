// Packs the downloaded models into small files the demo can open.
//   node convert.mjs <folder of BodyParts3D .obj files> <heart .glb> [<lung .glb>]
// BodyParts3D: (c) The Database Center for Life Science, CC BY 4.0.
// Heart and lungs: Human Reference Atlas (HuBMAP), CC BY 4.0.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MeshoptSimplifier as simplifier } from "three/examples/jsm/libs/meshopt_simplifier.module.js";
await simplifier.ready;
const here = path.dirname(fileURLToPath(import.meta.url));
mkdirSync(here + "/models", { recursive: true });
const [, , objs, heartFile, lungFile] = process.argv;

// First match wins: [pattern, key, system, triangles for the whole group, name]. No key: its own name.
const SKIP = /^$|^skin$|hair|cavity of|chamber|ventricle$|vitreous|lens|cornea|iris|choroid$|sclera|canal|lacrimal|nasolacrimal|eyelid|segmental|lingular|tributary|hepatic (artery|vein|duct)$|portal vein|hepatic artery|duct|mesocolon|mesentery|meso|papillary|leaflet|cusp|gingiva|hypothalamus|colliculus|habenula|tuber cinereum|aqueduct|pineal|retinaculum|testicular|prostate|urethra|sphincter|taenia|superior lobar|upper lobar|suprarenal (artery|vein)|choroidal|phrenic|thalamo|pontine|cerebellar|cerebral artery|communicating|basilar|spinal artery|ophthalmic|nasal cartilage|alar cartilage|splenial|occipital artery|perforating|carpal branch|recurrent|tarsal artery|epigastric|circumflex|scapular artery|cervical artery|thoraco-acromial|pharyn|palatini|uvular|levator palpebrae|(superior|inferior|medial|lateral) (rectus|oblique)$|ciliary|retina|nerve|ganglion|larynx|arytenoid|cricothyroid|vocal|eyebrow|check ligament|trochlea|anastomosis|lip$|external ear|corona ciliaris|tendinous ring|lumbrical|interosse|of foot$|of hand$|hallucis|digiti|membrane of|gemellus|obturator|piriformis|quadratus femoris|ligament|popliteus|plantaris|coccyge|pubococc|intercostal|costarum|transversus thoracis|subclavius|pollicis|anconeus|indicis|pronator quadratus|supinator|rotator|cervicis|longissimus|iliocostalis|semispinalis|spinalis|intertransvers|interspinal|longus (colli|capitis)|capitis|geniohyoid|mylohyoid|omohyoid|scalenus|sternothyroid|thyrohyoid|intermediate tendon|gluteus minimus|serratus posterior|glossus|stylo|multifid|tympani|stapedius|malleus|incus|stapes|pterygoid|coracobrachialis|pectineus|bronchial (branch|artery)|commissure|internal capsule|interventricular foramen|amygdala|caudate nucleus|choroid plexus|fornix|globus|hippocampus|interpeduncular|lamina terminalis|geniculate|mammillary|optic|putamen|stria term|thalamus|septum of tele|tentorium|raphe|aryepi|corniculate|penis|epididymis|seminal|testis|digital|set of|collateral|plantar|division of|segment of/;
const RULES = [
  [/mandible|lower.*tooth/, "mandible", "bone", 2600],
  [/parietal|occipital bone|frontal bone|temporal bone|sphenoid bone|ethmoid|maxilla|zygomatic|nasal bone|palatine bone|vomer|nasal concha|tooth|incisor|canine|molar/, "skull", "bone", 9000],
  [/hyoid/, null, "bone", 300], [/clavicle/, "clavicle", "bone", 600], [/scapula$/, "scapula", "bone", 1600],
  [/sternum|manubrium|xiphoid/, "sternum", "bone", 800], [/ rib$/, "ribs", "bone", 7200], [/costal cartilage/, "cartilage", "bone", 2400, "Costal cartilage"],
  [/vertebra$|^atlas$|^axis$/, "spine", "bone", 14000], [/intervertebral/, "disks", "other", 1600, "Intervertebral disks"],
  [/humerus/, "humerus", "bone", 1600], [/^radius/, "radius", "bone", 900], [/^ulna$/, "ulna", "bone", 900],
  [/(metacarpal|finger|thumb|capitate|hamate|lunate|pisiform|scaphoid|trapezium|trapezoid|triquetral)/, "hand", "bone", 7000],
  [/hip bone/, "pelvis", "bone", 3600], [/sacrum|coccyx/, "sacrum", "bone", 1500], [/femur/, "femur", "bone", 2000], [/patella/, "patella", "bone", 400],
  [/^tibia$/, "tibia", "bone", 1400], [/fibula/, "fibula", "bone", 900], [/(metatarsal bone|toe$|calcaneus|cuboid|cuneiform|navicular|talus)/, "foot", "bone", 6400],
  [/gyrus|insula|lobe$|lobule|white matter/, "brain", "nerve", 16000], [/cerebellum|pons|medulla|midbrain/, "brain", "nerve", 4000],
  [/trachea|main bronchus/, "trachea", "lungs", 2600], [/diaphragm/, "diaphragm", "muscle", 3000],
  [/wall of|auricle/, "heart", "heart", 5000], [/esophagus/, "esophagus", "gut", 900], [/stomach/, "stomach", "gut", 2400], [/hepatovenous|caudate lobe of liver/, "liver", "gut", 6000],
  [/gallbladder/, "gallbladder", "gut", 500], [/pancreas$/, "pancreas", "gut", 1600], [/jejunum|ileum|duodenum|ileocecal/, "smallintestine", "gut", 12000],
  [/colon$|rectum|appendix|cecum/, "largeintestine", "gut", 7000], [/spleen/, "spleen", "other", 900], [/kidney/, "kidneys", "urinary", 2400], [/ureter$/, null, "urinary", 400, "Ureter"], [/urinary bladder/, "bladder", "urinary", 900],
  [/adrenal/, null, "other", 400, "Adrenal gland"], [/thymus/, null, "other", 500, "Thymus"], [/submandibular/, null, "gut", 300, "Salivary gland"], [/tongue/, null, "muscle", 600],
  [/deltoid$/, "deltoid", "muscle", 2400], [/pectoralis major/, "pectoralis", "muscle", 2600], [/biceps brachii/, "biceps", "muscle", 1800], [/triceps brachii/, "triceps", "muscle", 2400],
  [/rectus abdominis/, "abdominals", "muscle", 1600], [/external oblique/, "oblique", "muscle", 2600], [/trapezius/, "trapezius", "muscle", 3000], [/latissimus/, "latissimus", "muscle", 2600],
  [/gluteus maximus/, "gluteus", "muscle", 2000], [/rectus femoris|vastus/, "quadriceps", "muscle", 5000], [/biceps femoris|semitendinosus|semimembranosus/, "hamstrings", "muscle", 4000],
  [/gastrocnemius/, "calf", "muscle", 1800], [/tibialis anterior/, "shin", "muscle", 1000],
  [/aorta|vena cava|iliac|subclavian|carotid|jugular|brachiocephalic|femoral artery|femoral vein|brachial artery|radial artery|ulnar artery|popliteal|tibial artery|renal artery|renal vein|celiac|mesenteric|splenic|gastric artery|pulmonary (trunk|artery|vein)|cephalic|basilic|saphenous|azygos|dorsalis|plantar/, null, "heart", 260],
  [/coronary|cardiac vein|conus|vein of|marginal/, "heartvessels", "heart", 2200, "Coronary vessels"],
  [/colic|cecal|appendicular|ileal|gastro|pancreatico|rectal|artery|vein|trunk|arch/, "skip", "heart", 0],
  [/.*/, null, "muscle", 420],
];
const SIDED = /^(right|left)\b|\b(right|left)\b/;

function readObj(file) {
  const t = readFileSync(file, "utf8"), v = [], f = [];
  for (const l of t.split("\n")) {
    // z up, front toward -y: turned to y up, front toward +z. Millimeters.
    if (l.startsWith("v ")) { const [x, y, z] = l.slice(2).trim().split(/\s+/).map(Number); v.push(x, z, -y); }
    else if (l.startsWith("f ")) { const c = l.slice(2).trim().split(/\s+/).map((s) => parseInt(s) - 1); for (let k = 2; k < c.length; k += 1) f.push(c[0], c[k - 1], c[k]); }
  }
  return { name: (/# English name : (.*)/.exec(t)?.[1] ?? "").trim(), v, f };
}
function readGlb(file) {
  const b = readFileSync(file), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), at = 28 + n;
  const read = (i) => {
    const a = j.accessors[i], w = j.bufferViews[a.bufferView], T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[a.componentType], c = a.type === "VEC3" ? 3 : 1;
    if (w.byteStride && w.byteStride !== T.BYTES_PER_ELEMENT * c) throw new Error("interleaved");
    const from = at + (w.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return Array.from(new T(b.buffer.slice(b.byteOffset + from, b.byteOffset + from + a.count * c * T.BYTES_PER_ELEMENT)));
  };
  return j.nodes.filter((x) => x.mesh !== undefined).map((x) => {
    const v = [], f = [];
    for (const p of j.meshes[x.mesh].primitives) { const base = v.length / 3; for (const y of read(p.attributes.POSITION)) v.push(y); for (const y of read(p.indices)) f.push(y + base); }
    return { name: x.name, v, f };
  });
}
/** Points in the same place become one, so the surface can be thinned without cracks. */
function weld({ v, f }, grid) {
  const seen = new Map(), out = [], to = [];
  for (let i = 0; i < v.length; i += 3) {
    const k = `${Math.round(v[i] / grid)},${Math.round(v[i + 1] / grid)},${Math.round(v[i + 2] / grid)}`;
    let n = seen.get(k);
    if (n === undefined) { n = out.length / 3; seen.set(k, n); out.push(v[i], v[i + 1], v[i + 2]); }
    to.push(n);
  }
  const g = [];
  for (let i = 0; i < f.length; i += 3) { const [a, b, c] = [to[f[i]], to[f[i + 1]], to[f[i + 2]]]; if (a !== b && b !== c && a !== c) g.push(a, b, c); }
  return { v: out, f: g };
}
function thin(m, tris) {
  const pos = new Float32Array(m.v);
  let idx = new Uint32Array(m.f);
  if (idx.length / 3 > tris) [idx] = simplifier.simplify(idx, pos, 3, Math.max(12, Math.floor(tris) * 3), 0.05, []);
  if (idx.length / 3 > tris * 1.5) [idx] = simplifier.simplifySloppy(idx, pos, 3, null, Math.floor(tris) * 3, 0.2);
  const to = new Map(), v = [], f = [];
  for (const i of idx) { let n = to.get(i); if (n === undefined) { n = v.length / 3; to.set(i, n); v.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); } f.push(n); }
  return { v, f };
}
function pack(file, parts, place) {
  const step = 1 / 40000, ints = [], idx = [], info = [];
  for (const p of parts) {
    const v0 = ints.length / 3, i0 = idx.length;
    if (p.v.length / 3 > 65535) throw new Error(p.name + " is too big");
    for (let i = 0; i < p.v.length; i += 3) for (const x of place(p.v[i], p.v[i + 1], p.v[i + 2])) ints.push(Math.round(x / step));
    for (const i of p.f) idx.push(i);
    info.push({ id: p.id, key: p.key, name: p.name, sys: p.sys, v: [v0, ints.length / 3 - v0], i: [i0, idx.length - i0] });
  }
  if (Math.max(...[0]) || ints.some((x) => Math.abs(x) > 32767)) throw new Error("out of range");
  writeFileSync(`${here}/models/${file}.bin`, Buffer.concat([Buffer.from(new Int16Array(ints).buffer), Buffer.from(new Uint16Array(idx).buffer)]));
  writeFileSync(`${here}/models/${file}.json`, JSON.stringify({ step, indexAt: ints.length * 2, parts: info }));
  console.log(file, info.length, "parts", idx.length / 3, "triangles", ((ints.length + idx.length) * 2 / 1e6).toFixed(2), "MB");
}

// ---------------------------------------------------------------- the body
const groups = new Map();
let skin = null;
const airways = [];
for (const f of readdirSync(objs).filter((x) => x.endsWith(".obj"))) {
  const m = readObj(path.join(objs, f)), low = m.name.toLowerCase();
  if (low === "skin") { skin = m; continue; }
  const side = SIDED.exec(low)?.[0] ?? "", bare = low.replace(/\b(right|left)\b\s*/g, "").trim();
  if (/segmental bronchial tree/.test(bare)) airways.push(m);
  if (SKIP.test(bare)) continue;
  const [, key, sys, tris, name] = RULES.find(([r]) => r.test(bare));
  if (key === "skip") continue;
  // A pair is one thing to learn, and two parts to look at: both light up.
  const id = `${key ?? bare}${side ? ` ${side}` : ""}`;
  const title = name ?? bare[0].toUpperCase() + bare.slice(1);
  if (!groups.has(id)) groups.set(id, { id, key, sys, name: title, tris, items: [], full: 0 });
  const g = groups.get(id), w = weld(m, 0.01);
  g.items.push(w); g.full += w.f.length / 3;
}
const both = (id) => ["left", "right"].filter((s) => groups.has(`${id} ${s}`)).length || 1;
const parts = [];
for (const g of groups.values()) {
  const tris = g.key ? g.tris / both(g.key) : g.tris, v = [], f = [];
  for (const it of g.items) { const t = thin(it, Math.max(40, (tris * it.f.length) / 3 / g.full)), base = v.length / 3; for (const x of t.v) v.push(x); for (const i of t.f) f.push(i + base); }
  parts.push({ ...g, v, f });
}
// For a school, the outline of the skin is left plain at the groin.
for (let i = 0; i < skin.v.length; i += 3) if (Math.abs(skin.v[i]) < 50 && skin.v[i + 1] > 740 && skin.v[i + 1] < 860) skin.v[i + 2] = Math.min(skin.v[i + 2], 162 + Math.max(0, skin.v[i + 1] - 790) * 0.35);
const groin = (i) => Math.abs(skin.v[i * 3]) < 50 && skin.v[i * 3 + 1] > 630 && skin.v[i * 3 + 1] <= 760 && skin.v[i * 3 + 2] > 85;
skin.f = skin.f.filter((_, i) => { const t = i - (i % 3); return !(groin(skin.f[t]) && groin(skin.f[t + 1]) && groin(skin.f[t + 2])); });
parts.push({ id: "skin", key: null, name: "Skin", sys: "skin", ...thin(weld(skin, 0.01), 9000) });

// Lungs: from the lung file if there is one, fitted round this body's own bronchi and rib cage.
const FEET = -78.1, TALL = 1719.5, H = 0.46, S = H / TALL;
if (lungFile) {
  // Both files hold the airways inside the lungs: the box round one set is laid on the box round the other.
  const box = (list) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const m of list) m.v.forEach((x, i) => { lo[i % 3] = Math.min(lo[i % 3], x); hi[i % 3] = Math.max(hi[i % 3], x); }); return [lo, hi]; };
  const all = readGlb(lungFile), [a0, a1] = box(all.filter((n) => /tertiary_bronchus/.test(n.name))), [b0, b1] = box(airways);
  console.log("airways, this body (mm):", b0.map(Math.round), b1.map(Math.round), "lung file:", a0, a1);
  // How far out the rib cage reaches from its middle, by height and direction: the lungs stay inside it.
  const cage = parts.filter((x) => ["ribs", "cartilage", "sternum"].includes(x.key)).map((x) => x.v), mid = 95, wall = new Map();
  const ring = (y, a) => {
    const id = `${Math.round(y / 8)},${Math.round(a * 12)}`;
    if (!wall.has(id)) {
      let r = 0;
      for (const v of cage) for (let i = 0; i < v.length; i += 3) {
        if (Math.abs(v[i + 1] - y) > 22) continue;
        const d = Math.abs(((Math.atan2(v[i + 2] - mid, v[i]) - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
        if (d < 0.2) r = Math.max(r, Math.hypot(v[i], v[i + 2] - mid));
      }
      wall.set(id, r || 60);
    }
    return wall.get(id);
  };
  let moved = 0, seen = 0;
  const tuck = (v) => { for (let i = 0; i < v.length; i += 3) { const r = Math.hypot(v[i], v[i + 2] - mid), most = ring(v[i + 1], Math.atan2(v[i + 2] - mid, v[i])) - 11; seen += 1; if (r > most) { moved += 1; v[i] *= most / r; v[i + 2] = mid + ((v[i + 2] - mid) * most) / r; } } };
  for (const side of ["left", "right"]) {
    const v = [], f = [];
    for (const n of all.filter((x) => x.name.includes(`_${side}_`) && /bronchopulmonary_segment/.test(x.name))) {
      const base = v.length / 3;
      n.v.forEach((x, i) => { const k = i % 3; v.push(b0[k] + ((x - a0[k]) / (a1[k] - a0[k])) * (b1[k] - b0[k])); });
      for (const i of n.f) f.push(i + base);
    }
    const t = thin(weld({ v, f }, 0.01), 3000);
    tuck(t.v);
    console.log("tucked in", moved, "of", seen);
    console.log("lung", side, box([t]).map((x) => x.map(Math.round)));
    parts.push({ id: `lungs ${side}`, key: "lungs", sys: "lungs", name: "Lungs", ...t });
  }
}
pack("body", parts, (x, y, z) => [x * S, (y - FEET) * S, (z - 100) * S]);
console.log(parts.map((p) => `${p.id}:${p.f.length / 3}`).join(" | "));

// ---------------------------------------------------------------- the heart, larger
const nodes = readGlb(heartFile).map((n) => ({ ...n, ...weld(n, 1e-6) }));
const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
for (const n of nodes) { const a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9]; n.v.forEach((x, i) => { a[i % 3] = Math.min(a[i % 3], x); b[i % 3] = Math.max(b[i % 3], x); }); console.log(n.name, a.map((x) => x.toFixed(3)), b.map((x) => x.toFixed(3))); a.forEach((x, i) => { lo[i] = Math.min(lo[i], x); hi[i] = Math.max(hi[i], b[i]); }); }
const NAMES = { mitral_valve: "Mitral valve", tricuspid_valve: "Tricuspid valve", aortic_valve: "Aortic valve", pulmonary_valve: "Pulmonary valve", left_cardiac_atrium: "Left atrium", right_cardiac_atrium: "Right atrium", heart_right_ventricle: "Right ventricle", heart_left_ventricle: "Left ventricle", interventricular_septum: "Septum" };
const big = Math.max(...hi.map((x, i) => x - lo[i])), k = 0.36 / big, mid = lo.map((x, i) => (x + hi[i]) / 2);
pack("heart", nodes.map((n) => { const key = n.name.replace("VH_M_", ""); return { id: key, key, sys: "heart", name: NAMES[key] ?? "Papillary muscle", ...thin(n, /valve/.test(key) ? 1500 : /papillary/.test(key) ? 300 : 9000) }; }), (x, y, z) => [(x - mid[0]) * k, (y - mid[1]) * k, (z - mid[2]) * k]);
