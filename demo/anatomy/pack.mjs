import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { MeshoptSimplifier as simplifier } from "three/examples/jsm/libs/meshopt_simplifier.module.js";
await simplifier.ready;
const here = path.dirname(fileURLToPath(import.meta.url));
mkdirSync(here + "/models", { recursive: true });

// Reading, thinning and packing models, for convert.mjs and regions.mjs.

export function readObj(file) {
  const t = readFileSync(file, "utf8"), v = [], f = [];
  for (const l of t.split("\n")) {
    // z up, front toward -y: turned to y up, front toward +z. Millimeters.
    if (l.startsWith("v ")) { const [x, y, z] = l.slice(2).trim().split(/\s+/).map(Number); v.push(x, z, -y); }
    else if (l.startsWith("f ")) { const c = l.slice(2).trim().split(/\s+/).map((s) => parseInt(s) - 1); for (let k = 2; k < c.length; k += 1) f.push(c[0], c[k - 1], c[k]); }
  }
  return { name: (/# English name : (.*)/.exec(t)?.[1] ?? "").trim(), v, f };
}
export function readGlb(file) {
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
export function weld({ v, f }, grid) {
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
export function thin(m, tris) {
  const pos = new Float32Array(m.v);
  let idx = new Uint32Array(m.f);
  if (idx.length / 3 > tris) [idx] = simplifier.simplify(idx, pos, 3, Math.max(12, Math.floor(tris) * 3), 0.05, []);
  if (idx.length / 3 > tris * 1.5) [idx] = simplifier.simplifySloppy(idx, pos, 3, null, Math.floor(tris) * 3, 0.2);
  const to = new Map(), v = [], f = [];
  for (const i of idx) { let n = to.get(i); if (n === undefined) { n = v.length / 3; to.set(i, n); v.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); } f.push(n); }
  return { v, f };
}
/** One small file: how long the names are, the names, then the numbers, all squeezed (app/ui/labs/dissection/body-model.ts opens it). */
const DEMO = ["body", "heart"];
export function save(file, names, numbers) {
  const words = Buffer.from(JSON.stringify(names)), head = Buffer.alloc(4 + Math.ceil(words.length / 4) * 4, " ");
  head.writeUInt32LE(head.length - 4); words.copy(head, 4);
  writeFileSync(DEMO.includes(file) ? `${here}/models/${file}.bin` : `${here}/../../public/labs/dissection/${file}.bin`, gzipSync(Buffer.concat([head, numbers]), { level: 9 }));
}
/** Only the points a part's triangles use: a leftover one would pull its middle, and so its label, somewhere else. */
function used(p) {
  if (p.e || p.a || p.g) return p;
  const at = new Map(), v = [], f = p.f.map((i) => { if (!at.has(i)) { at.set(i, at.size); v.push(p.v[i * 3], p.v[i * 3 + 1], p.v[i * 3 + 2]); } return at.get(i); });
  return { ...p, v, f };
}
/** `sides`: where each key part is seen from each side (sides.mjs), in the same millimeters. */
export function pack(file, all, place, sides) {
  const parts = all.map(used);
  const step = 1 / 40000, ints = [], idx = [], info = [];
  for (const p of parts) {
    const v0 = ints.length / 3, i0 = idx.length;
    if (p.v.length / 3 > 65535) throw new Error(p.name + " is too big");
    for (let i = 0; i < p.v.length; i += 3) for (const x of place(p.v[i], p.v[i + 1], p.v[i + 2])) ints.push(Math.round(x / step));
    for (const i of p.f) idx.push(i);
    info.push({ id: p.id, key: p.key, name: p.name, sys: p.sys, v: [v0, ints.length / 3 - v0], i: [i0, idx.length - i0], ...(sides?.has(p.id) && { best: sides.get(p.id).best, see: sides.get(p.id).see.map((q) => q && place(...q).map((x) => Math.round(x / step))) }) });
  }
  if (Math.max(...[0]) || ints.some((x) => Math.abs(x) > 32767)) throw new Error("out of range");
  const ends = parts.some((p) => p.e) ? parts.flatMap((p) => p.e ?? new Array(p.v.length / 3).fill(0)) : [];
  if (ends.length % 2) ends.push(0);
  const arms = parts.some((p) => p.a) ? parts.flatMap((p) => p.a ?? new Array(p.v.length / 3).fill(0)) : [];
  if (arms.length % 2) arms.push(0);
  const grain = parts.some((p) => p.g) ? parts.flatMap((p) => p.g ?? new Array((p.v.length / 3) * 2).fill(0)) : [];
  const names = { step, grainAt: grain.length ? ints.length * 2 : undefined, endsAt: ends.length ? (ints.length + grain.length) * 2 : undefined, armAt: arms.length ? (ints.length + grain.length + ends.length) * 2 : undefined, indexAt: (ints.length + grain.length + ends.length + arms.length) * 2, parts: info };
  save(file, names, Buffer.concat([Buffer.from(new Int16Array(ints).buffer), Buffer.from(new Int16Array(grain).buffer), Buffer.from(new Int16Array(ends).buffer), Buffer.from(new Int16Array(arms).buffer), Buffer.from(new Uint16Array(idx).buffer)]));
  console.log(file, info.length, "parts", idx.length / 3, "triangles", ((ints.length + idx.length) * 2 / 1e6).toFixed(2), "MB");
}
