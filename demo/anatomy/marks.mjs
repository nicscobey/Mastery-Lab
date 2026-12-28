// What bones.mjs (the arm) and leg-bones.mjs share: a scan by its name, and marking places on it.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { readObj, thin, weld } from "./pack.mjs";

const objs = process.argv[2], files = new Map();
for (const f of readdirSync(objs).filter((x) => x.endsWith(".obj"))) { const n = /# English name : (.*)/.exec(readFileSync(path.join(objs, f), "utf8").slice(0, 2000))?.[1]?.trim().toLowerCase(); if (n) files.set(n, path.join(objs, f)); }
export const scan = (name) => weld(readObj(files.get(name)), 0.01);
export const P = (m, i) => [m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]], sub = (a, b) => a.map((x, k) => x - b[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(...a), unit = (a) => a.map((x) => x / (len(a) || 1)), dist = (a, b) => len(sub(a, b));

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
export function bone(from, tris) {
  let m = typeof from === "string" ? scan(from) : from;
  if (m.f.length / 3 > tris) m = weld(thin(m, tris), 0.01);
  while (m.f.length / 3 < tris / 3) m = smooth(m);
  const n = Array.from({ length: m.v.length / 3 }, () => [0, 0, 0]), to = n.map(() => new Set());
  for (let i = 0; i < m.f.length; i += 3) { const t = m.f.slice(i, i + 3), [a, b, c] = t.map((j) => P(m, j)), u = sub(b, a), w = sub(c, a), x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; t.forEach((j, k) => { x.forEach((q, r) => { n[j][r] += q; }); to[j].add(t[(k + 1) % 3]).add(t[(k + 2) % 3]); }); }
  return { ...m, n: n.map(unit), to };
}
/** The piece of a bone round `seed` that passes, as one connected patch, lifted a little off it. */
export function mark(b, seed, pass, taken, lift = 0.45) {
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
export const ball = (c, r) => (p) => dist(p, c) < r;
/** Along a line of points. */
export const along = (pts, r) => (p) => pts.slice(1).some((b, i) => { const a = pts[i], u = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), u) / dot(u, u))); return dist(p, a.map((x, k) => x + u[k] * t)) < r; });
/** Facing about the same way as the bone does round a point. */
export const facing = (b, c, r, least) => { const u = facing.of(b, c, r); return (p, n) => dot(n, u) > least; };
facing.of = (b, c, r) => { const s = [0, 0, 0]; b.n.forEach((n, i) => { if (dist(P(b, i), c) < r) n.forEach((x, k) => { s[k] += x; }); }); return unit(s); };
export const both = (...l) => (p, n) => l.every((x) => x(p, n));
/** The ball that fits some points best: its middle and its radius. */
export function sphere(pts) {
  const A = Array.from({ length: 4 }, () => [0, 0, 0, 0, 0]);
  for (const p of pts) { const r = [...p.map((x) => 2 * x), 1, dot(p, p)]; for (let i = 0; i < 4; i += 1) for (let j = 0; j < 5; j += 1) A[i][j] += r[i] * r[j]; }
  for (let i = 0; i < 4; i += 1) { let k = i; for (let j = i; j < 4; j += 1) if (Math.abs(A[j][i]) > Math.abs(A[k][i])) k = j; [A[i], A[k]] = [A[k], A[i]]; for (let j = 0; j < 4; j += 1) if (j !== i) { const q = A[j][i] / A[i][i]; for (let c = i; c < 5; c += 1) A[j][c] -= q * A[i][c]; } }
  const s = A.map((r, i) => r[4] / r[i]), c = s.slice(0, 3);
  return { c, R: Math.sqrt(s[3] + dot(c, c)) };
}
export const join = (l) => { const v = [], f = []; for (const m of l) { const at = v.length / 3; for (const x of m.v) v.push(x); for (const i of m.f) f.push(i + at); } return { v, f }; };
export const step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, moved = (m, fn) => { const v = []; for (let i = 0; i < m.v.length; i += 3) v.push(...fn(m.v.slice(i, i + 3))); return { v, f: m.f }; };
