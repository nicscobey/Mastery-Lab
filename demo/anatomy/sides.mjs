// Where each key part of a bone is really seen, from 26 sides: a small
// picture of the bone is drawn from each, and the point deepest inside the
// part's own patch is kept. A part hidden behind something has none there.
import { listed } from "@/lib/labs/dissection/bones";
import { SIDES } from "@/lib/labs/dissection/sides";

const N = 320;
/** `shapes`: [{ id, v, f }], the bone first. Gives id → { see: (index of nearest point | null)[26], best }. */
function look(shapes) {
  const got = new Map(shapes.slice(1).map((s) => [s.id, { see: [], count: [] }]));
  for (const d of SIDES) {
    const up = Math.abs(d[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], one = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
    const X = one(cross(up, d)), Y = cross(d, X), on = (s) => { const o = new Float64Array(s.v.length); for (let i = 0; i < s.v.length; i += 3) for (const [k, a] of [X, Y, d].entries()) o[i + k] = s.v[i] * a[0] + s.v[i + 1] * a[1] + s.v[i + 2] * a[2]; return o; };
    const flat = shapes.map(on), lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (let i = 0; i < flat[0].length; i += 3) for (const k of [0, 1]) { lo[k] = Math.min(lo[k], flat[0][i + k]); hi[k] = Math.max(hi[k], flat[0][i + k]); }
    const size = Math.max(hi[0] - lo[0], hi[1] - lo[1]) * 1.04, to = (x, k) => ((x - (lo[k] + hi[k]) / 2) / size + 0.5) * N, deep = new Float64Array(N * N).fill(-Infinity), who = new Int16Array(N * N).fill(-1);
    shapes.forEach((s, n) => {
      const o = flat[n];
      for (let t = 0; t < s.f.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => { const i = s.f[t + k] * 3; return [to(o[i], 0), to(o[i + 1], 1), o[i + 2]]; }), area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (Math.abs(area) < 1e-9) continue;
        for (let y = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5)); y + 0.5 <= Math.max(a[1], b[1], c[1]) && y < N; y += 1) for (let x = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) - 0.5)); x + 0.5 <= Math.max(a[0], b[0], c[0]) && x < N; x += 1) {
          const px = x + 0.5, py = y + 0.5, u = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area, v = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area, w = 1 - u - v;
          if (u < 0 || v < 0 || w < 0) continue;
          const z = u * a[2] + v * b[2] + w * c[2];
          if (z > deep[y * N + x]) { deep[y * N + x] = z; who[y * N + x] = n; }
        }
      }
    });
    shapes.forEach((s, n) => {
      if (!n) return;
      // How far each of its pixels is from the patch's edge.
      const far = new Int16Array(N * N); let count = 0, cx = 0, cy = 0;
      for (let i = 0; i < N * N; i += 1) if (who[i] === n) { far[i] = 1; count += 1; cx += i % N; cy += Math.floor(i / N); }
      for (let r = 1, more = count > 0; more; r += 1) { more = false; for (let i = N; i < N * N - N; i += 1) if (far[i] === r && far[i - 1] >= r && far[i + 1] >= r && far[i - N] >= r && far[i + N] >= r) { far[i] = r + 1; more = true; } }
      let best = -1, score = -Infinity;
      for (let i = 0; i < N * N; i += 1) if (far[i]) { const at = far[i] - Math.hypot((i % N) - cx / count, Math.floor(i / N) - cy / count) * 0.15; if (at > score) { score = at; best = i; } }
      const p = best < 0 ? null : (() => { const x = (((best % N) + 0.5) / N - 0.5) * size + (lo[0] + hi[0]) / 2, y = ((Math.floor(best / N) + 0.5) / N - 0.5) * size + (lo[1] + hi[1]) / 2, z = deep[best]; return [0, 1, 2].map((k) => X[k] * x + Y[k] * y + d[k] * z); })();
      const g = got.get(s.id); g.see.push(p); g.count.push((count < 8 ? 0 : far[best] > 1 ? 1 : 0.2) * count * (size / N) ** 2);
    });
  }
  // In real area, not pixels: a long bone seen from its end fills the picture.
  for (const g of got.values()) {
    const most = Math.max(...g.count);
    // A sliver isn't enough to point at.
    g.see = g.see.map((p, i) => (p && g.count[i] > 0 && g.count[i] >= most * 0.07 ? p : null));
    const worth = g.count.map((c, i) => c * (1 - 0.35 * Math.abs(SIDES[i][1])) * (1 + 0.12 * SIDES[i][2])); g.best = worth.indexOf(Math.max(...worth));
  }
  return got;
}
/** For a whole set: a part of the lab's first version is looked at with only that version's parts on the bone. */
export function seen(parts, region) {
  const here = new Set(listed(region, null).places.map((p) => p.id)), all = new Map();
  // A part that's made of others isn't shown together with them: first the pieces, then the whole.
  const listedParts = region.set.flatMap((b) => b.parts), pieces = new Set(listedParts.filter((p) => p.of).map((p) => p.id)), whole = new Set(listedParts.flatMap((p) => p.of ?? []));
  for (const bone of parts.filter((p) => p.sys === "bone")) {
    const mine = parts.filter((p) => p.sys === "spot" && p.id.startsWith(bone.id + " ")), few = mine.filter((p) => here.has(p.id));
    if (few.length) for (const [id, g] of look([bone, ...few])) all.set(id, g);
    if (mine.length > few.length) for (const [id, g] of look([bone, ...mine.filter((p) => !whole.has(p.id))])) if (!here.has(id)) all.set(id, g);
    if (mine.some((p) => whole.has(p.id))) for (const [id, g] of look([bone, ...mine.filter((p) => !pieces.has(p.id))])) if (whole.has(id)) all.set(id, g);
  }
  return all;
}
