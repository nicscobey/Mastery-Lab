// The whole body's skin for the dissection table, for regions.mjs. BodyParts3D's
// skin is a thin shell: only its outside is used. Millimeters.
import { thin } from "./pack.mjs";

export function normals(m) {
  const n = new Float32Array(m.v.length), V = (i, k) => m.v[i * 3 + k];
  for (let i = 0; i < m.f.length; i += 3) {
    const [a, b, c] = [m.f[i], m.f[i + 1], m.f[i + 2]], u = [0, 1, 2].map((k) => V(b, k) - V(a, k)), w = [0, 1, 2].map((k) => V(c, k) - V(a, k));
    const x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const j of [a, b, c]) for (let k = 0; k < 3; k += 1) n[j * 3 + k] += x[k];
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; for (let k = 0; k < 3; k += 1) n[i + k] /= l; }
  return n;
}
const nextTo = (m) => { const to = Array.from({ length: m.v.length / 3 }, () => new Set()); for (let i = 0; i < m.f.length; i += 3) for (let k = 0; k < 3; k += 1) { to[m.f[i + k]].add(m.f[i + ((k + 1) % 3)]); to[m.f[i + k]].add(m.f[i + ((k + 2) % 3)]); } return to; };
/** Only the points used, and the triangles that pass. */
export function keep(m, pass) {
  const to = new Map(), v = [], f = [];
  for (let i = 0; i < m.f.length; i += 3) if (pass(m.f[i], m.f[i + 1], m.f[i + 2])) for (let k = 0; k < 3; k += 1) { const j = m.f[i + k]; if (!to.has(j)) { to.set(j, v.length / 3); v.push(m.v[j * 3], m.v[j * 3 + 1], m.v[j * 3 + 2]); } f.push(to.get(j)); }
  return { v, f };
}

/** The outside of the shell. A straight line out from the outside crosses the skin four times for each limb in its way; from the inside, two more. */
export function outside(m) {
  const n = normals(m), CELL = 10, count = m.v.length / 3, inner = new Float32Array(count);
  for (let axis = 0; axis < 3; axis += 1) {
    const [p, q] = [(axis + 1) % 3, (axis + 2) % 3], grid = new Map(), id = (a, b) => (a + 500) * 1000 + b + 500;
    for (let i = 0; i < m.f.length; i += 3) {
      const P = [0, 1, 2].map((k) => m.v[m.f[i + k] * 3 + p]), Q = [0, 1, 2].map((k) => m.v[m.f[i + k] * 3 + q]);
      for (let a = Math.floor(Math.min(...P) / CELL); a <= Math.floor(Math.max(...P) / CELL); a += 1) for (let b = Math.floor(Math.min(...Q) / CELL); b <= Math.floor(Math.max(...Q) / CELL); b += 1) { const k = id(a, b); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); }
    }
    for (let j = 0; j < count; j += 1) {
      const way = n[j * 3 + axis]; if (Math.abs(way) < 0.35) continue;
      const x = m.v[j * 3 + p] + 0.0137, y = m.v[j * 3 + q] + 0.0091, z = m.v[j * 3 + axis] + Math.sign(way) * 0.05;
      let hits = 0;
      for (const i of grid.get(id(Math.floor(x / CELL), Math.floor(y / CELL))) ?? []) {
        const [a, b, c] = [m.f[i] * 3, m.f[i + 1] * 3, m.f[i + 2] * 3]; if (a === j * 3 || b === j * 3 || c === j * 3) continue;
        const [x0, y0, x1, y1, x2, y2] = [m.v[a + p], m.v[a + q], m.v[b + p], m.v[b + q], m.v[c + p], m.v[c + q]], d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
        if (!d) continue;
        const s = ((x - x0) * (y2 - y0) - (x2 - x0) * (y - y0)) / d, t = ((x1 - x0) * (y - y0) - (x - x0) * (y1 - y0)) / d;
        if (s < 0 || t < 0 || s + t > 1) continue;
        if ((m.v[a + axis] + s * (m.v[b + axis] - m.v[a + axis]) + t * (m.v[c + axis] - m.v[a + axis]) - z) * way > 0) hits += 1;
      }
      const left = hits % 4; inner[j] += left === 2 ? 1 : left === 0 ? -1 : 0;
    }
  }
  let now = Array.from(inner, Math.sign);
  const to = nextTo(m);
  for (let round = 0; round < 8; round += 1) now = now.map((x, i) => { let s = x * 1.5; for (const j of to[i]) s += now[j]; return Math.sign(s); });
  return keep(m, (a, b, c) => now[a] + now[b] + now[c] < 0);
}

/** Drawn smooth, as a cloth pulled over it would be, where `where` says so. */
export function smoothed(m, where, rounds) {
  const to = nextTo(m), mine = []; for (let i = 0; i < m.v.length / 3; i += 1) if (where(m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2])) mine.push(i);
  const v = [...m.v];
  for (let round = 0; round < rounds; round += 1) for (const i of mine) for (let k = 0; k < 3; k += 1) { let s = 0; for (const j of to[i]) s += v[j * 3 + k]; v[i * 3 + k] = s / to[i].size; }
  return { v, f: m.f };
}
/** Without its loose bits: pieces with fewer than `least` triangles. */
export function whole(m, least) {
  const up = Array.from({ length: m.v.length / 3 }, (_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, size = new Map();
  for (let i = 0; i < m.f.length; i += 3) { up[root(m.f[i])] = root(m.f[i + 1]); up[root(m.f[i + 2])] = root(m.f[i + 1]); }
  for (let i = 0; i < m.f.length; i += 3) { const r = root(m.f[i]); size.set(r, (size.get(r) ?? 0) + 1); }
  return keep(m, (a) => size.get(root(a)) >= least);
}
/** The skin moved out, where it must be, to clear what's under it by `clear`. */
export function clearOf(m, under, near, clear) {
  const n = normals(m), CELL = 9, grid = new Map(), id = (a, b, c) => ((Math.floor(a / CELL) + 500) * 1000 + Math.floor(b / CELL) + 500) * 1000 + Math.floor(c / CELL) + 500;
  for (let i = 0; i < under.length; i += 3) { const k = id(under[i], under[i + 1], under[i + 2]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); }
  let push = new Float32Array(m.v.length / 3);
  for (let j = 0; j < push.length; j += 1) {
    const [x, y, z] = [m.v[j * 3], m.v[j * 3 + 1], m.v[j * 3 + 2]]; if (!near(x, y, z)) continue;
    for (let a = -3; a <= 3; a += 1) for (let b = -3; b <= 3; b += 1) for (let c = -3; c <= 3; c += 1) for (const i of grid.get(id(x + a * CELL, y + b * CELL, z + c * CELL)) ?? []) {
      const d = [under[i] - x, under[i + 1] - y, under[i + 2] - z], out = d[0] * n[j * 3] + d[1] * n[j * 3 + 1] + d[2] * n[j * 3 + 2], off = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 - out * out;
      if (off < 64 && out > -14 && out < 26) push[j] = Math.max(push[j], out + clear);
    }
  }
  // Where skin faces skin (the armpit), each side moves at most half the gap, so they never cross.
  const room = new Float32Array(push.length).fill(99), face = new Map();
  for (let j = 0; j < push.length; j += 1) { const k = id(m.v[j * 3], m.v[j * 3 + 1], m.v[j * 3 + 2]); if (!face.has(k)) face.set(k, []); face.get(k).push(j); }
  for (let j = 0; j < push.length; j += 1) {
    const [x, y, z] = [m.v[j * 3], m.v[j * 3 + 1], m.v[j * 3 + 2]]; if (!near(x, y, z)) continue;
    for (let a = -4; a <= 4; a += 1) for (let b = -4; b <= 4; b += 1) for (let c = -4; c <= 4; c += 1) for (const i of face.get(id(x + a * CELL, y + b * CELL, z + c * CELL)) ?? []) {
      if (n[i * 3] * n[j * 3] + n[i * 3 + 1] * n[j * 3 + 1] + n[i * 3 + 2] * n[j * 3 + 2] > -0.2) continue;
      const d = [m.v[i * 3] - x, m.v[i * 3 + 1] - y, m.v[i * 3 + 2] - z], out = d[0] * n[j * 3] + d[1] * n[j * 3 + 1] + d[2] * n[j * 3 + 2];
      if (out > -1 && d[0] ** 2 + d[1] ** 2 + d[2] ** 2 - out * out < 100) room[j] = Math.min(room[j], Math.max(0, out / 2 - 1));
    }
  }
  const to = nextTo(m); push = push.map((x, i) => Math.min(x, room[i])); const least = push;
  for (let round = 0; round < 14; round += 1) push = push.map((x, i) => { let s = x; for (const j of to[i]) s += push[j]; return Math.max(round < 11 ? least[i] : 0, s / (to[i].size + 1)); }).map((x, i) => Math.min(x, room[i]));
  return { ...m, v: m.v.map((x, i) => x + n[i] * push[Math.floor(i / 3)]) };
}

/** Cut in two along where `d` is 0: [where it is above, where it is below]. */
export function cut(m, d) {
  const v = [...m.v], D = Array.from({ length: v.length / 3 }, (_, i) => d(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]) || 1e-9), mid = new Map(), over = [], under = [];
  const at = (a, b) => { const k = a < b ? `${a},${b}` : `${b},${a}`; if (!mid.has(k)) { const t = D[a] / (D[a] - D[b]); mid.set(k, v.length / 3); for (let q = 0; q < 3; q += 1) v.push(v[a * 3 + q] + (v[b * 3 + q] - v[a * 3 + q]) * t); D.push(0); } return mid.get(k); };
  for (let i = 0; i < m.f.length; i += 3) {
    const t = m.f.slice(i, i + 3), up = t.map((j) => D[j] > 0), n = up.filter(Boolean).length;
    if (n === 3) { over.push(...t); continue; } if (!n) { under.push(...t); continue; }
    const k = up.indexOf(n === 1), a = t[k], b = t[(k + 1) % 3], c = t[(k + 2) % 3], p = at(a, b), q = at(a, c);
    (n === 1 ? over : under).push(a, p, q); (n === 1 ? under : over).push(p, b, c, p, c, q);
  }
  const all = () => true;
  return [keep({ v, f: over }, all), keep({ v, f: under }, all)];
}
export const joined = (a, b) => ({ v: [...a.v, ...b.v], f: [...a.f, ...b.f.map((i) => i + a.v.length / 3)] });

/** A piece of skin with the fat under it, as thick as `thick`, closed at its edges. */
export function flap(m, thick) {
  const n = normals(m), N = m.v.length / 3, v = [...m.v], f = [...m.f], g = new Array(N * 2).fill(0), edge = new Map();
  for (let i = 0; i < N; i += 1) { for (let k = 0; k < 3; k += 1) v.push(m.v[i * 3 + k] - n[i * 3 + k] * thick); g.push(0, 1000); }
  for (let i = 0; i < m.f.length; i += 3) { const [a, b, c] = m.f.slice(i, i + 3); f.push(a + N, c + N, b + N); for (const [p, q] of [[a, b], [b, c], [c, a]]) { const k = `${q},${p}`; if (edge.has(k)) edge.delete(k); else edge.set(`${p},${q}`, [p, q]); } }
  // The cut edge: its own points, so it stays sharp, and mostly fat.
  for (const [p, q] of edge.values()) { const at = v.length / 3; for (const j of [p, q, q + N, p + N]) { for (let k = 0; k < 3; k += 1) v.push(v[j * 3 + k]); g.push(0, j < N ? 500 : 1000); } f.push(at, at + 2, at + 1, at, at + 3, at + 2); }
  return { v, f, g };
}

/** A cloth laid over the hips: it rests on the body and falls to the table at the sides. `top`: how high things stand at x, y. */
export function cloth(m, { wide, low, high, table, back }) {
  if (back) { const c = cloth({ ...m, v: m.v.map((x, i) => (i % 3 === 2 ? -x : x)) }, { wide, low, high, table }); return { v: c.v.map((x, i) => (i % 3 === 2 ? -x : x)), f: c.f }; }
  const S = 6, nx = Math.round((2 * wide) / S), ny = Math.round((high - low) / S), h = new Float32Array((nx + 1) * (ny + 1)).fill(table);
  for (let i = 0; i < m.v.length; i += 3) { const a = Math.round((m.v[i] + wide) / S), b = Math.round((m.v[i + 1] - low) / S); for (let p = -1; p <= 1; p += 1) for (let q = -1; q <= 1; q += 1) if (a + p >= 0 && a + p <= nx && b + q >= 0 && b + q <= ny) { const k = (b + q) * (nx + 1) + a + p; h[k] = Math.max(h[k], m.v[i + 2]); } }
  const at = (g, a, b) => g[Math.max(0, Math.min(ny, b)) * (nx + 1) + Math.max(0, Math.min(nx, a))];
  let now = h.slice();
  for (let round = 0; round < 90; round += 1) now = now.map((_, k) => { const a = k % (nx + 1), b = Math.floor(k / (nx + 1)); return Math.max(h[k], (at(now, a + 1, b) + at(now, a - 1, b) + at(now, a, b + 1) + at(now, a, b - 1)) / 4 - 0.25); });
  for (let round = 0; round < 3; round += 1) now = now.map((x, k) => { const a = k % (nx + 1), b = Math.floor(k / (nx + 1)); return Math.max(h[k], (x + at(now, a + 1, b) + at(now, a - 1, b) + at(now, a, b + 1) + at(now, a, b - 1)) / 5); });
  const v = [], f = [];
  for (let b = 0; b <= ny; b += 1) for (let a = 0; a <= nx; a += 1) {
    const x = a * S - wide, y = b * S + low, side = Math.abs(x) / wide;
    v.push(x, y + Math.sin(x * 0.03) * 3 + Math.sin(x * 0.011 + 1) * 5, now[b * (nx + 1) + a] + 6 + side * side * (3 + 3 * Math.sin(y * 0.09 + x * 0.02)) + 1.6 * Math.sin(x * 0.05 + y * 0.06));
  }
  for (let b = 0; b < ny; b += 1) for (let a = 0; a < nx; a += 1) { const i = b * (nx + 1) + a; f.push(i, i + 1, i + nx + 2, i, i + nx + 2, i + nx + 1); }
  return { v, f };
}
export { thin };
