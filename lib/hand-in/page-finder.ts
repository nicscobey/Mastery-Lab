// Finds the sheet of paper in a camera picture, for the computer's camera
// (app/ui/hand-in/webcam.tsx; docs/review/hand-in-scan.md). Plain pixel math
// on a small copy of the picture (FIND_LONG_SIDE pixels), so it runs a few
// times a second on a slow laptop, with nothing to download and no picture
// leaving the computer.
//
// Paper is a bright, nearly colorless area with four straight sides and
// four corners in view, and it's brighter than what's right outside each
// side. A face is the wrong color and round; a wall, window or white shirt
// runs off the picture's edge. The steps:
//   1. close the ink: a max then a min filter, so writing doesn't cut the
//      paper into pieces;
//   2. at several brightness cut-offs, take each connected bright area;
//   3. wrap it (convex hull) and reduce the wrap to four corners;
//   4. keep it only if it fills those four corners, has a page's shape, sits
//      wholly inside the picture and stands out from its surroundings.
// White paper in front of a white wall doesn't stand out like that, so when
// nothing is found, page-edges.ts looks for the page's four faint edges.

import { findByEdges } from "@/lib/hand-in/page-edges";

export type Point = { x: number; y: number };
/** Corners in order: top left, top right, bottom right, bottom left, as fractions of the picture (0 to 1). */
export type Quad = [Point, Point, Point, Point];
export type Found = { state: "none" } | { state: "far"; quad: Quad } | { state: "page"; quad: Quad };

/** The long side of the copy to look at. */
export const FIND_LONG_SIDE = 320;
/** A page smaller than this part of the picture is too far away to read. */
export const MIN_AREA = 0.15;
const MIN_SEEN_AREA = 0.04;
/** Paper's color: (max - min) / max of red, green, blue. Skin is about 0.3 to 0.6. */
const MAX_SATURATION = 0.3;
/** How much brighter than its surroundings each side must be (0 to 255), along how much of it. */
const MIN_CONTRAST = 6;
const MIN_SIDE_SEEN = 0.55;

export function findPage(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Found {
  if (w < 40 || h < 40) return { state: "none" };
  const n = w * h;
  const luma = new Uint8Array(n);
  const colored = new Uint8Array(n);
  for (let i = 0, j = 0; j < n; i += 4, j += 1) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    luma[j] = (r * 77 + g * 150 + b * 29) >> 8;
    const max = Math.max(r, g, b);
    if (max > 0 && (max - Math.min(r, g, b)) / max > MAX_SATURATION) colored[j] = 1;
  }
  const radius = Math.max(2, Math.round(Math.max(w, h) / 80));
  const closed = rank(rank(luma, w, h, radius, true), w, h, radius, false);
  inkIsNotColor(colored, luma, closed, w, h, 2 * radius);

  let best: { quad: Point[]; area: number; score: number } | null = null;
  const label = new Int32Array(n);
  const stack = new Int32Array(n);
  // One connected area's row ends (all the hull needs), used again for each area.
  const left = new Int32Array(h);
  const right = new Int32Array(h);
  let next = 0;
  for (const cut of cutoffs(closed)) {
    label.fill(0);
    next = 0;
    for (let s = 0; s < n; s += 1) {
      if (label[s] || closed[s] < cut || colored[s]) continue;
      next += 1;
      let y0 = (s / w) | 0;
      let y1 = y0;
      left[y0] = -1;
      let size = 0;
      let top = 0;
      stack[top++] = s;
      label[s] = next;
      while (top > 0) {
        const p = stack[--top];
        const y = (p / w) | 0;
        const x = p - y * w;
        size += 1;
        while (y < y0) left[--y0] = -1;
        while (y > y1) left[++y1] = -1;
        if (left[y] === -1) left[y] = right[y] = x;
        else if (x < left[y]) left[y] = x;
        else if (x > right[y]) right[y] = x;
        for (let k = 0; k < 4; k += 1) {
          if (k === 0 ? x === 0 : k === 1 ? x === w - 1 : k === 2 ? y === 0 : y === h - 1) continue;
          const q = k === 0 ? p - 1 : k === 1 ? p + 1 : k === 2 ? p - w : p + w;
          if (label[q] || closed[q] < cut || colored[q]) continue;
          label[q] = next;
          stack[top++] = q;
        }
      }
      if (size < n * MIN_SEEN_AREA * 0.7) continue;
      left.fill(-1, 0, y0);
      left.fill(-1, y1 + 1);
      const got = asPage(left, right, size, closed, w, h);
      if (got && (!best || got.score > best.score)) best = got;
    }
  }
  if (!best || best.area < n * MIN_AREA) {
    const edges = findByEdges(w, h, luma, colored, n * MIN_AREA);
    if (edges) best = { ...edges, score: 0 };
  }
  if (!best || best.area < n * MIN_SEEN_AREA) return { state: "none" };
  const quad = inOrder(best.quad).map((p) => ({ x: p.x / w, y: p.y / h })) as Quad;
  return { state: best.area < n * MIN_AREA ? "far" : "page", quad };
}

/** Blue ink isn't a colored page: a dark colored mark is let off where less than half of what's around it is colored. (White print on a blue poster isn't.) */
function inkIsNotColor(colored: Uint8Array, luma: Uint8Array, closed: Uint8Array, w: number, h: number, r: number) {
  // Sums from the top left corner, so any square is quick to count.
  const sum = new Uint32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y += 1) for (let x = 0, row = 0; x < w; x += 1) {
    row += colored[y * w + x];
    sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
  }
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const j = y * w + x;
    if (!colored[j] || closed[j] - luma[j] <= 24) continue;
    const [x0, x1, y0, y1] = [Math.max(0, x - r), Math.min(w, x + r + 1), Math.max(0, y - r), Math.min(h, y + r + 1)];
    const count = sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0];
    if (count < 0.5 * (x1 - x0) * (y1 - y0)) colored[j] = 0;
  }
}

/** A cropped photo's page must be at least this part of the photo. */
const MIN_PHOTO_AREA = 0.2;

/**
 * The page to cut out of a phone's photo, or null to keep the whole photo.
 * More careful than the live camera, since nobody may look again: if there's
 * writing on something pale outside the four corners, what was found is a box
 * or a table on the page, or one of two pages, and nothing is cut off.
 */
export function pageInPhoto(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Quad | null {
  const found = findPage(rgba, w, h);
  if (found.state !== "page") return null;
  const px = found.quad.map((p) => ({ x: p.x * w, y: p.y * h }));
  if (area(px) < w * h * MIN_PHOTO_AREA) return null;
  const n = w * h;
  const luma = new Uint8Array(n);
  const colored = new Uint8Array(n);
  for (let i = 0, j = 0; j < n; i += 4, j += 1) {
    const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
    luma[j] = (r * 77 + g * 150 + b * 29) >> 8;
    const max = Math.max(r, g, b);
    if (max > 0 && (max - Math.min(r, g, b)) / max > MAX_SATURATION) colored[j] = 1;
  }
  const radius = Math.max(2, Math.round(Math.max(w, h) / 80));
  const closed = rank(rank(luma, w, h, radius, true), w, h, radius, false);
  const outer = withMargin(found.quad, 0.03).map((p) => ({ x: p.x * w, y: p.y * h }));
  const inside = (x: number, y: number) => outer.every((p, i) => cross(p, outer[(i + 1) % 4], { x, y }) >= 0);
  const shades: number[] = [];
  for (let j = 0; j < n; j += 7) if (inside(j % w, (j / w) | 0)) shades.push(closed[j]);
  const paper = shades.sort((a, b) => a - b)[shades.length >> 1] ?? 255;
  let written = 0;
  for (let j = 0; j < n; j += 1) {
    if (colored[j] || closed[j] < paper * 0.8 || closed[j] - luma[j] < 24) continue;
    if (!inside(j % w, (j / w) | 0)) written += 1;
  }
  return written > n * 0.004 ? null : found.quad;
}

/** Max (or min) over a square window, one direction at a time; the same work however wide the window (van Herk). */
export function rank<T extends Uint8Array | Float32Array>(src: T, w: number, h: number, r: number, max: boolean): T {
  const size = 2 * r + 1;
  const none = max ? -1 : 1e9;
  const pass = (from: T, along: number, across: number, step: number, jump: number) => {
    const to = from.slice() as T;
    const n = along + 2 * r;
    const line = new Float32Array(n).fill(none);
    const ahead = new Float32Array(n);
    const back = new Float32Array(n);
    for (let a = 0; a < across; a += 1) {
      for (let i = 0; i < along; i += 1) line[i + r] = from[a * jump + i * step];
      for (let i = 0; i < n; i += 1) {
        const v = line[i];
        const p = i % size === 0 ? none : ahead[i - 1];
        ahead[i] = (max ? v > p : v < p) ? v : p;
      }
      for (let i = n - 1; i >= 0; i -= 1) {
        const v = line[i];
        const p = i === n - 1 || i % size === size - 1 ? none : back[i + 1];
        back[i] = (max ? v > p : v < p) ? v : p;
      }
      for (let i = 0; i < along; i += 1) {
        const p = back[i];
        const q = ahead[i + 2 * r];
        to[a * jump + i * step] = (max ? p > q : p < q) ? p : q;
      }
    }
    return to;
  };
  return pass(pass(src, w, h, 1, w), h, w, w, 1);
}

/**
 * Brightness cut-offs to try: evenly through the picture's brighter range, then
 * closer together near the top, where white paper has to be told from a white
 * shirt or wall behind it.
 */
function cutoffs(gray: Uint8Array): number[] {
  const hist = new Uint32Array(256);
  for (const v of gray) hist[v] += 1;
  const at = (part: number) => {
    let left = gray.length * part;
    for (let v = 0; v < 256; v += 1) if ((left -= hist[v]) <= 0) return v;
    return 255;
  };
  const low = at(0.1);
  const high = at(0.98);
  const cuts = new Set<number>();
  for (let i = 1; i <= 10; i += 1) cuts.add(Math.round(low + ((high - low) * i) / 11));
  for (let v = high - 40; v < high; v += 4) cuts.add(v);
  return [...cuts].filter((c) => c >= 45);
}

function asPage(left: Int32Array, right: Int32Array, size: number, gray: Uint8Array, w: number, h: number) {
  const pts: Point[] = [];
  // Pixel edges, not centers, so a page's area isn't a pixel short all round.
  for (let y = 0; y < h; y += 1) {
    if (left[y] === -1) continue;
    pts.push({ x: left[y], y }, { x: left[y], y: y + 1 }, { x: right[y] + 1, y }, { x: right[y] + 1, y: y + 1 });
  }
  const wrap = hull(pts);
  const wrapArea = area(wrap);
  if (size < wrapArea * 0.78) return null; // hollow, or not one solid shape
  const quad = fourCorners(wrap);
  if (!quad) return null;
  const a = area(quad);
  // A circle or a face fills at most 0.79 of the four sides around it.
  const fill = wrapArea / a;
  if (fill < 0.88) return null;
  // All four corners in view: a page that's cut off can't be handed in whole.
  const edge = 1.5;
  if (quad.some((p) => p.x < edge || p.y < edge || p.x > w - edge || p.y > h - edge)) return null;
  const side = quad.map((p, i) => dist(p, quad[(i + 1) % 4]));
  if (Math.min(...side) < Math.max(w, h) * 0.1) return null;
  if (Math.max(side[0], side[2]) > 1.7 * Math.min(side[0], side[2]) || Math.max(side[1], side[3]) > 1.7 * Math.min(side[1], side[3])) return null;
  const one = (side[0] + side[2]) / 2;
  const two = (side[1] + side[3]) / 2;
  if (Math.max(one, two) / Math.min(one, two) > 2.1) return null; // a strip, a door, a lamp
  for (let i = 0; i < 4; i += 1) {
    const p = quad[i];
    const before = quad[(i + 3) % 4];
    const after = quad[(i + 1) % 4];
    const cos = ((before.x - p.x) * (after.x - p.x) + (before.y - p.y) * (after.y - p.y)) / (dist(before, p) * dist(after, p));
    if (Math.abs(cos) > 0.6) return null; // a corner under 53° or over 127°
  }
  // Brighter than what's just outside, along most of every side (a hand may cover some).
  const mid = { x: quad.reduce((s, p) => s + p.x, 0) / 4, y: quad.reduce((s, p) => s + p.y, 0) / 4 };
  const gap = Math.max(3, Math.max(w, h) / 60);
  let contrast = 1;
  for (let i = 0; i < 4; i += 1) {
    const p = quad[i];
    const q = quad[(i + 1) % 4];
    let nx = -(q.y - p.y) / side[i];
    let ny = (q.x - p.x) / side[i];
    if ((mid.x - p.x) * nx + (mid.y - p.y) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    let good = 0;
    const steps = 24;
    for (let k = 1; k < steps; k += 1) {
      const x = p.x + ((q.x - p.x) * k) / steps;
      const y = p.y + ((q.y - p.y) * k) / steps;
      const inside = look(gray, w, h, x + nx * gap, y + ny * gap);
      const outside = look(gray, w, h, x - nx * gap, y - ny * gap);
      if (inside - outside >= MIN_CONTRAST) good += 1;
    }
    contrast = Math.min(contrast, good / (steps - 1));
  }
  if (contrast < MIN_SIDE_SEEN) return null;
  // How well it fills its corners counts most: a page plus a bit of white shirt is bigger, but a worse fit.
  return { quad, area: a, score: (a / (w * h)) * fill ** 6 * contrast };
}

function look(gray: Uint8Array, w: number, h: number, x: number, y: number): number {
  const xi = Math.max(0, Math.min(w - 1, Math.floor(x)));
  const yi = Math.max(0, Math.min(h - 1, Math.floor(y)));
  return gray[yi * w + xi];
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

function area(poly: Point[]): number {
  let s = 0;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    s += p.x * q.y - q.x * p.y;
  });
  return Math.abs(s) / 2;
}

/** The convex hull (Andrew's monotone chain). */
function hull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const q of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half(p.reverse())];
}

/** Four sides around a convex shape: drop, again and again, the side whose loss adds the least area. */
function fourCorners(shape: Point[]): Point[] | null {
  const poly = [...shape];
  while (poly.length > 4) {
    let at = -1;
    let least = Infinity;
    let meet: Point | null = null;
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[(i + poly.length - 1) % poly.length];
      const b = poly[i];
      const c = poly[(i + 1) % poly.length];
      const d = poly[(i + 2) % poly.length];
      // Side b–c goes: a–b and d–c grow until they meet beyond it.
      const den = (b.x - a.x) * (c.y - d.y) - (b.y - a.y) * (c.x - d.x);
      if (Math.abs(den) < 1e-9) continue;
      const t = ((d.x - a.x) * (c.y - d.y) - (d.y - a.y) * (c.x - d.x)) / den;
      if (t < 1) continue;
      const m = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
      const adds = area([b, m, c]);
      if (adds < least) {
        least = adds;
        at = i;
        meet = m;
      }
    }
    if (at === -1 || !meet) return null;
    const c = (at + 1) % poly.length;
    poly[at] = meet;
    poly.splice(c, 1);
  }
  return poly.length === 4 ? poly : null;
}

/** Clockwise on screen from the top left corner. */
function inOrder(q: Point[]): Point[] {
  const cx = q.reduce((s, p) => s + p.x, 0) / 4;
  const cy = q.reduce((s, p) => s + p.y, 0) / 4;
  const round = [...q].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  const first = round.reduce((m, p, i) => (p.x + p.y < round[m].x + round[m].y ? i : m), 0);
  return [0, 1, 2, 3].map((i) => round[(first + i) % 4]);
}

/** How far the page moved between two looks: the most any corner did, as a part of the picture. */
export function moved(a: Quad, b: Quad): number {
  return Math.max(...a.map((p, i) => dist(p, b[i])));
}

// ---- Cropping: the page alone, flattened as if seen straight on ----

/** The flattened page's size in pixels, from its corners in a w × h picture. */
export function pageSize(quad: Quad, w: number, h: number, longSide: number): { width: number; height: number } {
  const q = quad.map((p) => ({ x: p.x * w, y: p.y * h }));
  const across = Math.max(dist(q[0], q[1]), dist(q[3], q[2]));
  const down = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const scale = Math.min(1, longSide / Math.max(across, down));
  return { width: Math.max(1, Math.round(across * scale)), height: Math.max(1, Math.round(down * scale)) };
}

/** The corners moved out a little (1%), so writing at the very edge isn't lost. */
export function withMargin(quad: Quad, by = 0.01): Quad {
  const cx = quad.reduce((s, p) => s + p.x, 0) / 4;
  const cy = quad.reduce((s, p) => s + p.y, 0) / 4;
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  return quad.map((p) => ({ x: clamp(p.x + (p.x - cx) * 2 * by), y: clamp(p.y + (p.y - cy) * 2 * by) })) as Quad;
}

/** The part of the picture inside the four corners, stretched flat to outW × outH (RGBA, smoothly sampled). */
export function flatten(src: Uint8ClampedArray, w: number, h: number, quad: Quad, outW: number, outH: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(outW * outH * 4);
  const [a, b, c, d] = quad.map((p) => ({ x: p.x * w - 0.5, y: p.y * h - 0.5 }));
  // The projective map from the unit square to the four corners.
  const dx1 = b.x - c.x;
  const dx2 = d.x - c.x;
  const dx3 = a.x - b.x + c.x - d.x;
  const dy1 = b.y - c.y;
  const dy2 = d.y - c.y;
  const dy3 = a.y - b.y + c.y - d.y;
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const k = (dx1 * dy3 - dx3 * dy1) / den;
  const m0 = b.x - a.x + g * b.x;
  const m1 = d.x - a.x + k * d.x;
  const m3 = b.y - a.y + g * b.y;
  const m4 = d.y - a.y + k * d.y;
  for (let y = 0, o = 0; y < outH; y += 1) {
    const v = (y + 0.5) / outH;
    for (let x = 0; x < outW; x += 1, o += 4) {
      const u = (x + 0.5) / outW;
      const z = g * u + k * v + 1;
      const sx = Math.max(0, Math.min(w - 1.001, (m0 * u + m1 * v + a.x) / z));
      const sy = Math.max(0, Math.min(h - 1.001, (m3 * u + m4 * v + a.y) / z));
      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const i = (y0 * w + x0) * 4;
      const j = i + w * 4;
      for (let ch = 0; ch < 3; ch += 1) {
        const top = src[i + ch] + (src[i + 4 + ch] - src[i + ch]) * fx;
        const bottom = src[j + ch] + (src[j + 4 + ch] - src[j + ch]) * fx;
        out[o + ch] = top + (bottom - top) * fy;
      }
      out[o + 3] = 255;
    }
  }
  return out;
}

// ---- When to take the picture by itself ----

/** A page is steady while no corner moves more than this part of the picture between looks. */
const STILL = 0.025;
const STEADY_MS = 1000;
/** After a picture, the page must be gone this long before the next one is taken by itself. */
const GONE_MS = 700;

/** Watches look after look and says when to take the picture by itself: once per page. */
export class AutoShot {
  private last: Quad | null = null;
  private goodSince: number | null = null;
  private goneSince: number | null = null;
  /** True after a picture, until that page is taken away. */
  waiting = false;

  /** One look at time `now` (ms). `ready`: a page is in view and it's sharp and bright enough. */
  look(now: number, quad: Quad | null, ready: boolean): boolean {
    if (!quad) {
      this.goneSince ??= now;
      if (now - this.goneSince >= GONE_MS) this.waiting = false;
    } else {
      this.goneSince = null;
    }
    const still = quad !== null && this.last !== null && moved(quad, this.last) <= STILL;
    this.last = quad;
    if (!ready || !still || this.waiting) {
      this.goodSince = null;
      return false;
    }
    this.goodSince ??= now;
    return now - this.goodSince >= STEADY_MS;
  }

  /** A picture was taken (by itself or with the button). */
  taken(): void {
    this.waiting = true;
    this.goodSince = null;
    this.goneSince = null;
  }
}
