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
/** The same surface in smaller triangles, no edge longer than `edge`: a mark on it gets an even outline where the scan is coarse. */
export function fine(b, edge) {
  const v = b.v.slice(); let f = b.f;
  for (let round = 0; round < 6; round += 1) {
    const mid = new Map(), out = []; let cut = false;
    const at = (a, c) => { const k = a < c ? a * 1e6 + c : c * 1e6 + a; if (!mid.has(k)) { const d = Math.hypot(...[0, 1, 2].map((q) => v[a * 3 + q] - v[c * 3 + q])); if (d > edge) { mid.set(k, v.length / 3); v.push(...[0, 1, 2].map((q) => (v[a * 3 + q] + v[c * 3 + q]) / 2)); cut = true; } else mid.set(k, -1); } return mid.get(k); };
    for (let i = 0; i < f.length; i += 3) {
      const t = f.slice(i, i + 3), m = t.map((a, k) => at(a, t[(k + 1) % 3])), n = m.filter((x) => x >= 0).length;
      if (n === 0) out.push(...t);
      else if (n === 3) out.push(t[0], m[0], m[2], m[0], t[1], m[1], m[2], m[1], t[2], ...m);
      else { const k = n === 1 ? m.findIndex((x) => x >= 0) : (m.findIndex((x) => x < 0) + 1) % 3, [a, c, d] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]], x = m[k], y = m[(k + 1) % 3]; if (n === 1) out.push(a, x, d, x, c, d); else out.push(x, c, y, a, x, y, a, y, d); }
    }
    f = out; if (!cut) break;
  }
  return bone({ v, f }, f.length / 3);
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
/** Every triangle a mark hasn't taken and that passes, connected or not. It lies a little lower than the marks. */
export const all = (b, pass, taken, lift = 0.45) => { const at = new Map(), v = [], f = []; for (let i = 0; i < b.f.length; i += 3) { const t = b.f.slice(i, i + 3), [x, y, z] = t.map((j) => P(b, j)); if (t.every((j) => taken.has(j)) || !pass(x.map((q, k) => (q + y[k] + z[k]) / 3), unit(b.n[t[0]].map((q, k) => q + b.n[t[1]][k] + b.n[t[2]][k])))) continue; for (const j of t) { if (!at.has(j)) { at.set(j, v.length / 3); P(b, j).forEach((q, k) => v.push(q + b.n[j][k] * lift)); } f.push(at.get(j)); } } return { v, f }; };
/** The side of a surface where `fn` is above 0, cut clean along the line where it is 0. */
export function side(m, fn) {
  const v = m.v.slice(), h = Array.from({ length: m.v.length / 3 }, (_, i) => fn(P(m, i))), f = [], cuts = new Map();
  const at = (a, b) => { const k = a < b ? `${a},${b}` : `${b},${a}`; if (!cuts.has(k)) { const t = h[a] / (h[a] - h[b]), A = P(m, a), B = P(m, b); cuts.set(k, v.length / 3); v.push(...A.map((x, q) => x + (B[q] - x) * t)); } return cuts.get(k); };
  for (let i = 0; i < m.f.length; i += 3) { const t = m.f.slice(i, i + 3), out = []; t.forEach((a, k) => { const b = t[(k + 1) % 3]; if (h[a] > 0) out.push(a); if (h[a] > 0 !== h[b] > 0) out.push(at(a, b)); }); for (let k = 2; k < out.length; k += 1) f.push(out[0], out[k - 1], out[k]); }
  return weld({ v, f }, 0.001);
}
/** A hole in a bone, filled with a thin sheet from edge to edge: seen along the line it's widest from. */
export function hole(b, c, r) {
  const near = b.n.map((_, i) => P(b, i)).filter((p) => dist(p, c) < r), N = 72;
  const seen = (n) => { const u = unit(Math.abs(n[1]) < 0.9 ? [n[2], 0, -n[0]] : [1, 0, 0]), w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], rim = Array(N).fill(null); for (const p of near) { const d = sub(p, c), x = dot(d, u), y = dot(d, w), a = Math.floor(((Math.atan2(y, x) / (2 * Math.PI) + 1) % 1) * N), q = Math.hypot(x, y); if (!rim[a] || q < rim[a].q) rim[a] = { q, h: dot(d, n) }; } return { u, w, rim, area: rim.reduce((s, x) => s + (x ? x.q ** 2 : 0), 0) }; };
  let best = null; for (let i = 0; i < 400; i += 1) { const y = 1 - (i + 0.5) / 400, a = i * 2.39996, q = Math.sqrt(1 - y * y), n = [q * Math.cos(a), y, q * Math.sin(a)], s = seen(n); if (!best || s.area > best.area) best = { ...s, n }; }
  const { u, w, n, rim } = best, ease = (k) => { const l = [-2, -1, 0, 1, 2].map((d) => rim[(k + d + N) % N]).filter(Boolean); return { q: Math.min(...l.map((x) => x.q)) * 0.98, h: l.reduce((s, x) => s + x.h, 0) / l.length }; }, soft = (l) => l.map((_, k) => { const o = { q: 0, h: 0 }; for (let d = -3; d < 4; d += 1) { const x = l[(k + d + N) % N]; o.q += x.q / 7; o.h += x.h / 7; } return o; }), edge = soft(rim.map((_, k) => ease(k))), mid = edge.reduce((s, x) => s + x.h, 0) / N, v = [], f = [], R = 5, put = (a, q, h) => v.push(...c.map((x, k) => x + (u[k] * Math.cos(a) + w[k] * Math.sin(a)) * q + n[k] * h));
  put(0, 0, mid); for (let k = 1; k <= R; k += 1) edge.forEach(({ q, h }, i) => put(((i + 0.5) / N) * 2 * Math.PI, (q * k) / R, mid + (h - mid) * (k / R) ** 2));
  for (let i = 0; i < N; i += 1) { const j = (i + 1) % N; f.push(0, 1 + i, 1 + j); for (let k = 0; k < R - 1; k += 1) { const A = 1 + k * N; f.push(A + i, A + N + i, A + N + j, A + i, A + N + j, A + j); } }
  // Both sides, so it's seen and picked from either.
  return { v: [...v, ...v], f: [...f, ...Array.from({ length: f.length / 3 }, (_, i) => [f[i * 3], f[i * 3 + 2], f[i * 3 + 1]].map((x) => x + v.length / 3)).flat()] };
}
