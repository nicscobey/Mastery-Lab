// The second way to find a sheet of paper (page-finder.ts tries it when the
// first finds nothing): by its four straight edges, however faint, and
// whichever side is the brighter one. White paper held up in front of a white
// wall is often a little darker than the wall, so it can't be found as "the
// bright area"; docs/review/hand-in-scan-2.md has the measurements. The steps:
//   1. fill in the writing, then thin the picture to edge points, down to just above the camera's noise;
//   2. find the straight lines they lie on (a Hough transform, in which a long
//      faint edge counts as much as a strong one);
//   3. try every two lines across with every two lines down: each side of the
//      page needs edge points along most of it (a hand or a sleeve may hide
//      some), and they should stop at the corners;
//   4. keep it only if what's inside is paper: one even, nearly colorless
//      shade, with something darker written on it. More
//      writing is a better fit: a page, not a page and the door beside it.

import { rank, type Point } from "@/lib/hand-in/page-finder";

const ANGLES = 90;
const STEP = Math.PI / ANGLES;
/** The most lines tried in each direction, from each look. */
const MAX_LINES = 11;
/** How much of each side must show an edge, and of all four together. */
const MIN_SIDE = 0.27;
const MIN_ALL = 0.55;
/** Edges allowed right across the inside: a box or a table drawn on the page, but not a plaid shirt. */
const MAX_INSIDE = 2;
/** The least of the page that must have writing: a few lines of it. A blank panel or tile has none. */
const MIN_WRITTEN = 0.2;

/** `seen`: edge points along it up to each place; `solid`: only those still there with the writing filled in. */
type Line = { nx: number; ny: number; d: number; seen: Uint16Array; solid: Uint16Array; along: number; flat: boolean };

export type EdgeQuad = { quad: Point[]; area: number };

/**
 * The page's corners, in pixels, or null. `luma`: brightness; `colored`: 1 where it's too colorful for paper.
 */
export function findByEdges(w: number, h: number, luma: Uint8Array, colored: Uint8Array, minArea: number): EdgeQuad | null {
  // Twice: with the writing filled in, so its rows don't look like edges, and as it is, for faint edges.
  const { calm, closed } = fillIn(luma, w, h);
  const filled = edgePoints(closed, w, h);
  const plain = edgePoints(luma, w, h);
  const either = plain.bin.map((b, i) => (b < 0 ? filled.bin[i] : b));
  const lines: Line[] = [];
  straightLines(filled.points, filled.bin, either, filled.bin, w, h, lines);
  const firstLook = lines.length;
  straightLines(plain.points, plain.bin, either, filled.bin, w, h, lines);
  const across = lines.filter((l) => l.flat);
  const down = lines.filter((l) => !l.flat);
  const tries: { quad: Point[]; area: number; score: number }[] = [];
  for (let a = 0; a < across.length; a += 1) for (let b = a + 1; b < across.length; b += 1) {
    if (!facing(across[a], across[b])) continue;
    for (let c = 0; c < down.length; c += 1) for (let d = c + 1; d < down.length; d += 1) {
      if (!facing(down[c], down[d])) continue;
      const got = fourSides([across[a], down[c], across[b], down[d]], w, h, minArea);
      if (got) tries.push(got);
    }
  }
  tries.sort((p, q) => q.score - p.score);
  let best: (typeof tries)[number] | null = null;
  for (const t of tries.slice(0, 40)) {
    // Paper has no long edges inside it: a page plus a piece of the wall beside it does.
    const inside = linesInside(t.quad, lines.slice(0, firstLook));
    if (inside > MAX_INSIDE) continue;
    const written = writingOn(t.quad, w, h, calm, closed, colored);
    if (written < MIN_WRITTEN) continue;
    t.score += 0.4 * written - 0.4 * inside;
    if (!best || t.score > best.score) best = t;
  }
  return best;
}

/** The picture with its noise softened first, then thin dark marks (writing) filled in. */
function fillIn(luma: Uint8Array, w: number, h: number) {
  const r = Math.max(2, Math.round(Math.max(w, h) / 80));
  const calm = soften(soften(luma, w, h, 1, w, 1), h, w, w, 1, 1);
  return { calm, closed: rank(rank(calm, w, h, r, true), w, h, r, false) };
}

/** Edge points one pixel wide, each with the angle bin of the line it could lie on (-1: not an edge). */
function edgePoints(gray: Uint8Array | Float32Array, w: number, h: number) {
  const n = w * h;
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  const mag = new Float32Array(n);
  // Soften (1 2 3 4 3 2 1 each way) so faint edges rise above the noise.
  const flat = soften(soften(gray, w, h, 1, w, 3), h, w, w, 1, 3);
  for (let y = 1; y < h - 1; y += 1) for (let x = 1; x < w - 1; x += 1) {
    const i = y * w + x;
    gx[i] = flat[i + 1] - flat[i - 1];
    gy[i] = flat[i + w] - flat[i - w];
    mag[i] = Math.sqrt(gx[i] * gx[i] + gy[i] * gy[i]);
  }
  // The typical slope is the noise: most of a picture has no edge.
  const hist = new Uint32Array(1024);
  for (let i = 0; i < n; i += 1) hist[Math.min(1023, (mag[i] * 16) | 0)] += 1;
  let half = n / 2;
  let typical = 0;
  while (typical < 1023 && (half -= hist[typical]) > 0) typical += 1;
  const least = Math.max(1.2, Math.min(4, (typical / 16) * 2.2));
  const bin = new Int16Array(n).fill(-1);
  const points: number[] = [];
  for (let y = 2; y < h - 2; y += 1) for (let x = 2; x < w - 2; x += 1) {
    const i = y * w + x;
    const m = mag[i];
    if (m < least) continue;
    const ax = Math.round(gx[i] / m);
    const ay = Math.round(gy[i] / m);
    if (m < mag[i + ay * w + ax] || m <= mag[i - ay * w - ax]) continue;
    bin[i] = ((Math.round(Math.atan2(gy[i], gx[i]) / STEP) % ANGLES) + ANGLES) % ANGLES;
    points.push(i);
  }
  return { points, bin };
}

function soften(from: Uint8Array | Float32Array, along: number, across: number, step: number, jump: number, R: number): Float32Array {
  const to = new Float32Array(from.length);
  for (let a = 0; a < across; a += 1) for (let i = 0; i < along; i += 1) {
    let sum = 0;
    for (let k = -R; k <= R; k += 1) sum += (R + 1 - Math.abs(k)) * from[a * jump + Math.max(0, Math.min(along - 1, i + k)) * step];
    to[a * jump + i * step] = sum / (R + 1) ** 2;
  }
  return to;
}

const binGap = (a: number, b: number) => Math.min(Math.abs(a - b), ANGLES - Math.abs(a - b));

/** Adds to `lines` the longest straight lines through these points, skipping ones already there. */
function straightLines(points: number[], bin: Int16Array, either: Int16Array, filled: Int16Array, w: number, h: number, lines: Line[]) {
  const size = Math.ceil(Math.hypot(w, h));
  const wide = 2 * size + 1;
  const cos = Array.from({ length: ANGLES }, (_, t) => Math.cos(t * STEP));
  const sin = Array.from({ length: ANGLES }, (_, t) => Math.sin(t * STEP));
  const votes = new Uint16Array(ANGLES * wide);
  for (const p of points) {
    const x = p % w;
    const y = (p / w) | 0;
    for (let k = -2; k <= 2; k += 1) {
      const t = (bin[p] + k + ANGLES) % ANGLES;
      votes[t * wide + Math.round(x * cos[t] + y * sin[t]) + size] += 1;
    }
  }
  const near = (t: number, r: number) => votes[t * wide + r] + (r > 0 ? votes[t * wide + r - 1] : 0) + (r < wide - 1 ? votes[t * wide + r + 1] : 0);
  const least = Math.min(w, h) * 0.13;
  const peaks: { t: number; r: number; v: number }[] = [];
  for (let t = 0; t < ANGLES; t += 1) for (let r = 0; r < wide; r += 1) {
    if (!votes[t * wide + r]) continue;
    const v = near(t, r);
    if (v >= least) peaks.push({ t, r, v });
  }
  peaks.sort((a, b) => b.v - a.v);
  const count = [0, 0];
  for (const { t, r } of peaks) {
    const [nx, ny, d] = [cos[t], sin[t], r - size];
    // The same line again, a degree or a pixel off: near it all the way across the picture.
    const same = lines.some((l) => {
      const dot = l.nx * nx + l.ny * ny;
      if (Math.abs(dot) < 0.994) return false;
      return Math.abs((w / 2) * l.nx + (h / 2) * l.ny - l.d - Math.sign(dot) * ((w / 2) * nx + (h / 2) * ny - d)) < 4;
    });
    if (same) continue;
    const way = Math.abs(ny) >= Math.SQRT1_2 ? 0 : 1;
    if (count[way] >= MAX_LINES) continue;
    count[way] += 1;
    const flat = way === 0;
    lines.push({ nx, ny, d, flat, along: flat ? w : h, seen: profile(t, d, nx, ny, either, w, h), solid: profile(t, d, nx, ny, filled, w, h) });
    if (count[0] >= MAX_LINES && count[1] >= MAX_LINES) break;
  }
}

/** How many edge points lie along the line up to each place, so any stretch of it is quick to ask about. */
function profile(t: number, d: number, nx: number, ny: number, bin: Int16Array, w: number, h: number): Uint16Array {
  const flat = Math.abs(ny) >= Math.SQRT1_2;
  const along = flat ? w : h;
  const seen = new Uint16Array(along + 1);
  for (let i = 0; i < along; i += 1) {
    const at = flat ? (d - nx * i) / ny : (d - ny * i) / nx;
    let hit = 0;
    for (let k = -2; k <= 2 && !hit; k += 1) {
      const j = Math.round(at) + k;
      if (j < 0 || j >= (flat ? h : w)) continue;
      const b = bin[flat ? j * w + i : i * w + j];
      if (b >= 0 && binGap(b, t) <= 5) hit = 1;
    }
    seen[i + 1] = seen[i] + hit;
  }
  return seen;
}

/** Two opposite sides of a page: within about 25° of each other. */
const facing = (a: Line, b: Line) => Math.abs(a.nx * b.nx + a.ny * b.ny) > 0.9;

function meet(a: Line, b: Line): Point | null {
  const den = a.nx * b.ny - a.ny * b.nx;
  if (Math.abs(den) < 0.5) return null;
  return { x: (a.d * b.ny - a.ny * b.d) / den, y: (a.nx * b.d - a.d * b.nx) / den };
}

/** The part of the line between two places on it that shows an edge. */
function shown(l: Line, from: number, to: number, seen = l.seen): number {
  const a = Math.max(0, Math.min(l.along, Math.round(Math.min(from, to))));
  const b = Math.max(0, Math.min(l.along, Math.round(Math.max(from, to))));
  return b > a ? (seen[b] - seen[a]) / (b - a) : 0;
}

function fourSides(l: [Line, Line, Line, Line], w: number, h: number, minArea: number) {
  const quad: Point[] = [];
  for (let i = 0; i < 4; i += 1) {
    const p = meet(l[i], l[(i + 1) % 4]);
    // All four corners in view: a page that's cut off can't be handed in whole.
    if (!p || p.x < 1.5 || p.y < 1.5 || p.x > w - 1.5 || p.y > h - 1.5) return null;
    quad.push(p);
  }
  let twice = 0;
  for (let i = 0; i < 4; i += 1) {
    const q = quad[(i + 1) % 4];
    twice += quad[i].x * q.y - q.x * quad[i].y;
  }
  const area = Math.abs(twice) / 2;
  if (area < minArea) return null;
  const len = quad.map((p, i) => Math.hypot(p.x - quad[(i + 3) % 4].x, p.y - quad[(i + 3) % 4].y));
  if (Math.max(len[0], len[2]) > 1.6 * Math.min(len[0], len[2]) || Math.max(len[1], len[3]) > 1.6 * Math.min(len[1], len[3])) return null;
  const ratio = (len[0] + len[2]) / (len[1] + len[3]);
  if (ratio > 1.9 || ratio < 1 / 1.9) return null;
  let all = 0;
  let solid = 0;
  let over = 0;
  for (let i = 0; i < 4; i += 1) {
    const flat = l[i].flat;
    const [a, b] = [quad[(i + 3) % 4], quad[i]].map((p) => (flat ? p.x : p.y));
    const s = shown(l[i], a, b);
    if (s < MIN_SIDE) return null;
    all += s / 4;
    // A row of writing isn't a side: with the writing filled in, it's gone.
    solid += shown(l[i], a, b, l[i].solid) / 4;
    // A page's edge stops at its corners; a shelf's, a door's or a line of writing's goes on.
    const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
    const past = (hi - lo) * 0.15;
    over += (shown(l[i], lo - past - 3, lo - 3) + shown(l[i], hi + 3, hi + past + 3)) / 8;
  }
  if (all < MIN_ALL || over > 0.25) return null;
  return { quad, area, score: ((all + solid) / 2 - 0.5 * over) * (area / (w * h)) ** 0.25 };
}

/** Long edges that run through the inside, well away from its sides: 1 for each that shows all the way across. */
function linesInside(quad: Point[], lines: Line[]): number {
  let total = 0;
  const long = Math.max(...quad.map((p) => (Math.abs(p.x - quad[0].x) + Math.abs(p.y - quad[0].y)))) * 0.06;
  for (const l of lines) {
    // Where it crosses the four sides.
    const off = quad.map((p) => p.x * l.nx + p.y * l.ny - l.d);
    const at: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const j = (i + 1) % 4;
      if (off[i] > 0 === off[j] > 0) continue;
      const part = off[i] / (off[i] - off[j]);
      at.push(l.flat ? quad[i].x + (quad[j].x - quad[i].x) * part : quad[i].y + (quad[j].y - quad[i].y) * part);
    }
    if (at.length !== 2) continue;
    // One that hugs a side is the side itself, seen a little off.
    const [a, b] = [0, 1, 2, 3].map((i) => Math.max(Math.abs(off[i]), Math.abs(off[(i + 1) % 4]))).sort((p, q) => p - q);
    if (a < long || b < long) continue;
    const s = shown(l, at[0], at[1], l.solid);
    if (s > 0.35) total += s;
  }
  return total;
}

/**
 * How much of it has writing (0 to 1, by squares of a 6 × 6 grid), or 0 when
 * what's inside isn't paper: one even shade, nearly colorless.
 */
function writingOn(quad: Point[], w: number, h: number, calm: Float32Array, closed: Float32Array, colored: Uint8Array): number {
  const shades: number[] = [];
  const squares = new Uint8Array(36);
  let color = 0;
  const N = 42;
  for (let j = 0; j < N; j += 1) for (let k = 0; k < N; k += 1) {
    const u = 0.05 + (0.9 * (k + 0.5)) / N;
    const v = 0.05 + (0.9 * (j + 0.5)) / N;
    const x = (quad[0].x * (1 - u) + quad[1].x * u) * (1 - v) + (quad[3].x * (1 - u) + quad[2].x * u) * v;
    const y = (quad[0].y * (1 - u) + quad[1].y * u) * (1 - v) + (quad[3].y * (1 - u) + quad[2].y * u) * v;
    const i = Math.max(0, Math.min(h - 1, y | 0)) * w + Math.max(0, Math.min(w - 1, x | 0));
    color += colored[i];
    shades.push(closed[i]);
    if (closed[i] - calm[i] > Math.max(8, closed[i] * 0.06)) squares[((j / 7) | 0) * 6 + ((k / 7) | 0)] += 1;
  }
  const n = N * N;
  if (color / n > 0.15) return 0;
  shades.sort((a, b) => a - b);
  const paper = shades[(n * 0.6) | 0];
  if (paper < 50) return 0;
  if (shades.filter((s) => Math.abs(s - paper) < Math.max(12, paper * 0.16)).length / n < 0.72) return 0;
  // In at least three of the six rows, so stripes on a sleeve under a door's panel don't count.
  const rows = [0, 1, 2, 3, 4, 5].filter((r) => squares.subarray(r * 6, r * 6 + 6).some((c) => c >= 2)).length;
  return rows < 3 ? 0 : squares.filter((c) => c >= 2).length / 36;
}
