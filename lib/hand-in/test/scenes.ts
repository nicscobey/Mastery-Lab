// Drawn camera pictures for the page finder's tests: a page, a person, a room
// or a classroom's white wall, with a lens's softness and a camera's noise.
// Drawn at three times the size and shrunk, so edges look like a camera's.
import type { Point } from "../page-finder";

export type Rgb = [number, number, number];
type Paint = Rgb | ((x: number, y: number) => Rgb);

export class Picture {
  private big: Float32Array;
  private readonly up = 3;
  readonly w: number;
  readonly h: number;
  constructor(w: number, h: number, bg: Paint) {
    this.w = w;
    this.h = h;
    this.big = new Float32Array(w * h * 9 * 3);
    this.paint(() => true, bg);
  }
  /** Coordinates everywhere are fractions of the picture, 0 to 1. */
  paint(inside: (x: number, y: number) => boolean, color: Paint, alpha = 1, box = [0, 0, 1, 1]) {
    const [W, H] = [this.w * this.up, this.h * this.up];
    const [x0, y0, x1, y1] = [box[0] * W, box[1] * H, box[2] * W, box[3] * H].map((v, i) => Math.max(0, Math.min(i % 2 ? H : W, i < 2 ? Math.floor(v) : Math.ceil(v))));
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) {
      const [u, v] = [(x + 0.5) / W, (y + 0.5) / H];
      if (!inside(u, v)) continue;
      const c = typeof color === "function" ? color(u, v) : color;
      for (let k = 0; k < 3; k += 1) { const i = (y * W + x) * 3 + k; this.big[i] += (c[k] - this.big[i]) * alpha; }
    }
    return this;
  }
  /** rx and ry as parts of the width and the height. */
  oval(cx: number, cy: number, rx: number, ry: number, c: Paint, alpha = 1) {
    return this.paint((x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1, c, alpha, [cx - rx, cy - ry, cx + rx, cy + ry]);
  }
  poly(q: Point[], c: Paint, alpha = 1) {
    return this.paint((x, y) => q.every((p, i) => { const r = q[(i + 1) % q.length]; return (r.x - p.x) * (y - p.y) - (r.y - p.y) * (x - p.x) >= 0; }), c, alpha, [Math.min(...q.map((p) => p.x)), Math.min(...q.map((p) => p.y)), Math.max(...q.map((p) => p.x)), Math.max(...q.map((p) => p.y))]);
  }
  person(shirt: Rgb = [70, 90, 130], skin: Rgb = [214, 160, 130], x = 0.5) {
    return this.oval(x, 0.33, 0.13, 0.27, [50, 38, 30]).oval(x, 1.12, 0.4, 0.42, shirt).oval(x, 0.4, 0.1, 0.23, skin)
      .oval(x - 0.04, 0.36, 0.015, 0.015, [30, 25, 25]).oval(x + 0.04, 0.36, 0.015, 0.015, [30, 25, 25]).oval(x, 0.53, 0.035, 0.015, [150, 70, 70]);
  }
  /** A sheet with lines of writing. */
  page(q: Point[], paper: Paint = [225, 222, 212], ink = 0.85) {
    this.poly(q, paper);
    const at = (u: number, v: number) => {
      const t = { x: q[0].x + (q[1].x - q[0].x) * u, y: q[0].y + (q[1].y - q[0].y) * u };
      const b = { x: q[3].x + (q[2].x - q[3].x) * u, y: q[3].y + (q[2].y - q[3].y) * u };
      return { x: t.x + (b.x - t.x) * v, y: t.y + (b.y - t.y) * v };
    };
    for (let v = 0.1; v < 0.92; v += 0.06) {
      const end = 0.55 + 0.35 * Math.abs(Math.sin(v * 70));
      for (let u = 0.1; u < end; u += 0.028) {
        if (Math.sin(u * 60 + v * 40) < -0.6) continue;
        this.poly([at(u, v), at(u + 0.02, v), at(u + 0.02, v + 0.022), at(u, v + 0.022)], [45, 50, 90], ink);
      }
    }
    return this;
  }
  fingers(q: Point[], skin: Rgb = [214, 160, 130]) {
    for (const [a, b] of [[q[0], q[3]], [q[1], q[2]]]) this.oval((a.x + b.x) / 2, (a.y + b.y) / 2, 0.035, 0.07, skin);
    return this;
  }
  /** The camera's picture: shrunk, softened (passes of a 3 × 3 blur) and noisy. */
  shoot({ noise = 5, soft = 1, seed = 7 } = {}): Uint8ClampedArray {
    const { w, h, up } = this;
    let px = new Float32Array(w * h * 3);
    for (let y = 0; y < h * up; y += 1) for (let x = 0; x < w * up; x += 1) for (let k = 0; k < 3; k += 1)
      px[(((y / up) | 0) * w + ((x / up) | 0)) * 3 + k] += this.big[(y * w * up + x) * 3 + k] / (up * up);
    for (let s = 0; s < soft; s += 1) {
      const to = new Float32Array(px.length);
      for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) for (let k = 0; k < 3; k += 1) {
        let sum = 0;
        for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1)
          sum += px[(Math.min(h - 1, Math.max(0, y + j)) * w + Math.min(w - 1, Math.max(0, x + i))) * 3 + k];
        to[(y * w + x) * 3 + k] = sum / 9;
      }
      px = to;
    }
    let r = seed;
    const rand = () => (r = (r * 48271) % 2147483647) / 2147483647;
    const out = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      const n = (rand() + rand() - 1) * noise;
      for (let k = 0; k < 3; k += 1) out[i * 4 + k] = px[i * 3 + k] + n + (rand() - 0.5) * noise * 0.6;
      out[i * 4 + 3] = 255;
    }
    return out;
  }
}

/** Four corners from x, y pairs, clockwise from the top left. */
export const corners = (...n: number[]): Point[] => [0, 2, 4, 6].map((i) => ({ x: n[i], y: n[i + 1] }));
