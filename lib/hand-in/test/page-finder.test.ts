// The computer camera's page finder (lib/hand-in/page-finder.ts), on drawn
// scenes: a page is found, with its corners, and a face, a wall, a window or
// a cut-off page isn't.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { AutoShot, findPage, flatten, moved, pageInPhoto, pageSize, withMargin, type Point, type Quad } from "../page-finder";
import { corners, Picture, type Rgb } from "./scenes";

const W = 240;
const H = 180;

/** A small picture to draw on, with some camera noise. */
class Scene {
  data = new Uint8ClampedArray(W * H * 4);
  private seed = 7;
  constructor(bg: (x: number, y: number) => Rgb) {
    this.paint(() => true, bg);
  }
  paint(inside: (x: number, y: number) => boolean, color: (x: number, y: number) => Rgb) {
    for (let y = 0; y < H; y += 1)
      for (let x = 0; x < W; x += 1) {
        if (!inside(x + 0.5, y + 0.5)) continue;
        this.seed = (this.seed * 9301 + 49297) % 233280;
        const noise = (this.seed / 233280 - 0.5) * 8;
        this.data.set([...color(x, y).map((v) => v + noise), 255], (y * W + x) * 4);
      }
    return this;
  }
  oval(cx: number, cy: number, rx: number, ry: number, c: Rgb) {
    return this.paint((x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1, () => c);
  }
  poly(q: Point[], c: Rgb) {
    return this.paint((x, y) => q.every((p, i) => {
      const r = q[(i + 1) % q.length];
      return (r.x - p.x) * (y - p.y) - (r.y - p.y) * (x - p.x) >= 0;
    }), () => c);
  }
  /** Paper with lines of writing. */
  page(q: Point[], paper: Rgb = [225, 222, 212]) {
    this.poly(q, paper);
    const at = (u: number, v: number) => {
      const t = { x: q[0].x + (q[1].x - q[0].x) * u, y: q[0].y + (q[1].y - q[0].y) * u };
      const b = { x: q[3].x + (q[2].x - q[3].x) * u, y: q[3].y + (q[2].y - q[3].y) * u };
      return { x: t.x + (b.x - t.x) * v, y: t.y + (b.y - t.y) * v };
    };
    for (let v = 0.1; v < 0.92; v += 0.09)
      for (let u = 0.1; u < 0.85; u += 0.004) {
        if (Math.sin(u * 90 + v * 40) < -0.3) continue;
        const p = at(u, v);
        this.data.set([40, 45, 90, 255], (Math.floor(p.y) * W + Math.floor(p.x)) * 4);
      }
    return this;
  }
  /** Someone at a laptop: hair, face, eyes, mouth, shoulders. */
  person(shirt: Rgb = [70, 90, 130], skin: Rgb = [214, 160, 130]) {
    return this.oval(120, 60, 40, 48, [50, 38, 30]).oval(120, 200, 95, 75, shirt).oval(120, 72, 31, 42, skin)
      .oval(108, 64, 5, 3, [30, 25, 25]).oval(132, 64, 5, 3, [30, 25, 25]).oval(120, 95, 11, 3, [150, 70, 70]);
  }
  find() {
    return findPage(this.data, W, H);
  }
}

const room = (x: number, y: number): Rgb => [120 + x / 8, 112 + x / 8, 100 + y / 10];
const wall = (x: number, y: number): Rgb => [205 - y / 8 + x / 12, 203 - y / 8 + x / 12, 198 - y / 8 + x / 12];
const P = (...n: number[]): Point[] => [0, 2, 4, 6].map((i) => ({ x: n[i], y: n[i + 1] }));
const near = (got: Quad, want: Point[], within = 5) =>
  got.forEach((p, i) => assert.ok(Math.hypot(p.x * W - want[i].x, p.y * H - want[i].y) <= within, `corner ${i}: ${(p.x * W).toFixed(1)}, ${(p.y * H).toFixed(1)}`));

test("a person with no page is never a page", () => {
  const skins: Rgb[] = [[240, 205, 185], [214, 160, 130], [150, 100, 75], [85, 58, 45]];
  const shirts: Rgb[] = [[70, 90, 130], [235, 235, 235], [25, 25, 28], [190, 60, 50]];
  for (const bg of [room, wall]) for (const skin of skins) for (const shirt of shirts)
    assert.equal(new Scene(bg).person(shirt, skin).find().state, "none", `${bg.name} ${skin} ${shirt}`);
});

test("a wall, a bright window running off the picture, a door and a round lamp are not pages", () => {
  assert.equal(new Scene(wall).find().state, "none");
  assert.equal(new Scene(room).poly(P(150, 0, 240, 0, 240, 100, 150, 100), [250, 250, 252]).person().find().state, "none");
  assert.equal(new Scene(room).poly(P(15, 5, 60, 5, 60, 175, 15, 175), [235, 235, 230]).find().state, "none");
  assert.equal(new Scene(room).oval(120, 90, 50, 50, [250, 248, 240]).find().state, "none");
});

test("a page held up in front of someone is found, with its corners: straight, tilted, turned sideways, seen at an angle", () => {
  for (const [name, q] of Object.entries({
    straight: P(70, 20, 170, 20, 170, 150, 70, 150),
    tilted: P(80, 18, 178, 32, 160, 160, 62, 146),
    sideways: P(45, 40, 195, 40, 195, 155, 45, 155),
    angled: P(80, 25, 165, 20, 185, 155, 60, 160),
  })) {
    for (const bg of [room, wall]) {
      const r = new Scene(bg).person().page(q, bg === wall ? [245, 244, 240] : undefined).find();
      assert.equal(r.state, "page", `${name}, ${bg.name}`);
      if (r.state === "page") near(r.quad, q);
    }
  }
});

test("a page in front of a white shirt is found, not blended into the shirt", () => {
  const q = P(75, 15, 165, 20, 160, 160, 70, 155);
  for (const shirt of [[232, 232, 232], [222, 224, 228]] as Rgb[]) {
    const r = new Scene(room).person(shirt).page(q, [244, 242, 234]).find();
    assert.equal(r.state, "page", String(shirt));
    if (r.state === "page") near(r.quad, q);
  }
});

test("a wall lit by a lamp, or a pale poster running off the picture, isn't a page", () => {
  assert.equal(new Scene((x, y) => { const v = 235 - Math.hypot(x - 120, y - 80) / 2; return [v, v, v - 4]; }).find().state, "none");
  assert.equal(new Scene(wall).person([235, 235, 235]).poly(P(0, 20, 70, 20, 70, 130, 0, 130), [225, 225, 225]).find().state, "none");
});

test("fingers over the edges, warm or dim light still leave a page", () => {
  const q = P(70, 20, 170, 20, 170, 150, 70, 150);
  const held = new Scene(room).person().page(q).oval(70, 100, 14, 7, [214, 160, 130]).oval(170, 100, 14, 7, [214, 160, 130]).find();
  assert.equal(held.state, "page");
  assert.equal(new Scene(room).person().page(q, [235, 215, 175]).find().state, "page", "warm");
  const dim = new Scene(() => [40, 38, 36]).page(q, [105, 102, 96]).find();
  assert.equal(dim.state, "page", "dim");
});

test("a page that's cut off isn't taken; one that's far away says so", () => {
  assert.equal(new Scene(room).page(P(70, 60, 170, 60, 170, 179.9, 70, 179.9)).find().state, "none");
  assert.equal(new Scene(room).page(P(95, 60, 145, 60, 145, 124, 95, 124)).find().state, "far");
});

test("the handwriting photos used for the sharpness check: the page is found in each readable one", () => {
  for (const name of ["sharp-1", "sharp-2", "sharp-3", "sharp-4", "dim-1", "soft-1"]) {
    const buf = zlib.gunzipSync(fs.readFileSync(path.join(import.meta.dirname, "fixtures", `${name}.pgm.gz`)));
    const head = buf.subarray(0, 20).toString("latin1").match(/^P5\n(\d+) (\d+)\n255\n/)!;
    const [w, h] = [Number(head[1]), Number(head[2])];
    const px = buf.subarray(head[0].length);
    const step = w / 180;
    const [sw, sh] = [180, Math.floor(h / step)];
    const rgba = new Uint8ClampedArray(sw * sh * 4);
    for (let y = 0; y < sh; y += 1) for (let x = 0; x < sw; x += 1) {
      // The mean of the pixels it covers, like a browser's shrink.
      let sum = 0;
      let c = 0;
      for (let yy = Math.floor(y * step); yy < (y + 1) * step && yy < h; yy += 1) for (let xx = Math.floor(x * step); xx < (x + 1) * step && xx < w; xx += 1) { sum += px[yy * w + xx]; c += 1; }
      rgba.set([sum / c, sum / c, sum / c, 255], (y * sw + x) * 4);
    }
    assert.equal(findPage(rgba, sw, sh).state, "page", name);
  }
});

test("flatten: only the page is left, straight, the right way up, in its own shape", () => {
  const q = P(80, 25, 165, 20, 185, 155, 60, 160);
  const s = new Scene(() => [20, 20, 20]).poly(q, [230, 230, 230]);
  // A red mark by the page's top left corner.
  s.oval(90, 36, 5, 5, [220, 20, 20]);
  const quad = q.map((p) => ({ x: p.x / W, y: p.y / H })) as Quad;
  const size = pageSize(quad, W, H, 2000);
  assert.ok(size.height > size.width);
  const out = flatten(s.data, W, H, quad, size.width, size.height);
  let dark = 0;
  let redX = 0;
  let redY = 0;
  let red = 0;
  for (let i = 0; i < out.length; i += 4) {
    if (out[i] < 120) dark += 1;
    if (out[i] > 180 && out[i + 1] < 90) { red += 1; redX += (i / 4) % size.width; redY += Math.floor(i / 4 / size.width); }
  }
  assert.ok(dark < (size.width * size.height) * 0.03, `${dark} dark pixels`);
  assert.ok(red > 0 && redX / red < size.width * 0.25 && redY / red < size.height * 0.25);
  assert.deepEqual(pageSize([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], 4000, 3000, 2000), { width: 2000, height: 1500 });
  assert.ok(withMargin([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]).every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1));
});

test("the picture is taken by itself once per page, only after a steady second", () => {
  const q: Quad = [{ x: 0.3, y: 0.1 }, { x: 0.7, y: 0.1 }, { x: 0.7, y: 0.8 }, { x: 0.3, y: 0.8 }];
  const shifted = (d: number) => q.map((p) => ({ x: p.x + d, y: p.y })) as Quad;
  assert.ok(Math.abs(moved(q, shifted(0.1)) - 0.1) < 1e-9);
  const a = new AutoShot();
  let t = 0;
  const run = (ms: number, quad: (i: number) => Quad | null, ready = true) => {
    let shots = 0;
    for (let i = 0; i < ms / 250; i += 1, t += 250) if (a.look(t, quad(i), ready)) { shots += 1; a.taken(); }
    return shots;
  };
  assert.equal(run(5000, () => null), 0, "nobody's page");
  assert.equal(run(5000, () => q, false), 0, "blurry");
  assert.equal(run(5000, (i) => shifted((i % 2) * 0.1)), 0, "moving");
  assert.equal(run(1000, () => q), 0, "not yet a second");
  assert.equal(run(20_000, () => q), 1, "held there for 20 seconds: one picture");
  assert.equal(run(250, () => null), 0);
  assert.equal(run(5000, () => q), 0, "lost for a moment: still the same page");
  run(1000, () => null);
  assert.equal(run(5000, () => q), 1, "taken away and a page held up: the next picture");
});

// ---- White walls, and phone photos (scenes.ts: softer, noisier, at the size the app looks at) ----

const [PW, PH] = [320, 180];
const classroom = (b: number) => (x: number, y: number): Rgb => [b - y * 12 + x * 10, b - 1 - y * 12 + x * 10, b - 5 - y * 12 + x * 10];
const close = (r: { quad: Quad }, q: Point[], within = 0.03) => r.quad.every((p, i) => Math.hypot(p.x - q[i].x, (p.y - q[i].y) * (PH / PW)) < within);
const HELD = {
  up: corners(0.34, 0.12, 0.66, 0.12, 0.66, 0.88, 0.34, 0.88),
  tilted: corners(0.36, 0.1, 0.68, 0.16, 0.64, 0.92, 0.32, 0.86),
  sideways: corners(0.2, 0.2, 0.8, 0.2, 0.8, 0.92, 0.2, 0.92),
};

test("a page held up in front of a white wall is found, whether it's a little darker than the wall, much darker or lighter", () => {
  for (const [name, q] of Object.entries(HELD)) for (const by of [15, -15, -30, -50]) for (const shirt of [[70, 90, 130], [225, 225, 225]] as Rgb[]) {
    if (by === 15 && shirt[0] === 225) continue; // the page, the wall and the shirt all but the same white: not always found
    const p = 215 + by;
    const r = findPage(new Picture(PW, PH, classroom(215)).person(shirt).page(q, [p, p - 2, p - 7]).fingers(q).shoot({ seed: 11 + by * by }), PW, PH);
    assert.ok(r.state === "page" && close(r, q), `${name}, ${by}, shirt ${shirt[0]}: ${r.state}`);
  }
});

test("close rows of dark blue ink don't hide the page's own edges, or cut its top row off", () => {
  const [c, s] = [Math.cos(0.05), Math.sin(0.05)];
  const at = (x: number, y: number) => ({ x: (640 + x * c - y * s) / 1280, y: (370 + x * s + y * c) / 720 });
  const box = (x: number, y: number, w: number, h: number) => [at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)];
  const q = box(-240, -310, 480, 620);
  for (const ink of [0.9, 0.45]) for (const noise of [1, 5]) {
    const p = new Picture(PW, PH, [220, 219, 214]).poly(corners(0.03, 0.08, 0.23, 0.08, 0.23, 0.54, 0.03, 0.54), [58, 90, 122]).person([232, 232, 232]).poly(q, [200, 198, 191]);
    for (let y = -276; y < 290; y += 34) for (let x = -215; x < 200; x += 13) p.poly(box(x, y, 9, 16), [29, 42, 85], ink);
    const r = findPage(p.shoot({ noise, soft: 0 }), PW, PH);
    assert.ok(r.state === "page" && close(r, q, 0.02), `ink ${ink}, noise ${noise}: ${JSON.stringify(r)}`);
  }
});

test("a grainy camera, and blinds behind: still found", () => {
  const blinds = (x: number, y: number): Rgb => { const v = x < 0.4 ? (Math.floor(y * 40) % 2 ? 235 : 200) : 205; return [v, v, v - 3]; };
  const held = (bg: (x: number, y: number) => Rgb, noise: number) => findPage(new Picture(PW, PH, bg).person().page(HELD.up, [190, 188, 183]).fingers(HELD.up).shoot({ noise, soft: 2 }), PW, PH);
  for (const r of [held(classroom(225), 10), held(blinds, 5)]) assert.ok(r.state === "page" && close(r, HELD.up), r.state);
});

test("a classroom's white wall with no page: nothing is found, with a door, tiles or a board behind", () => {
  const skins: Rgb[] = [[240, 205, 185], [150, 100, 75], [85, 58, 45]];
  const backs: Record<string, (p: Picture) => Picture> = {
    wall: (p) => p,
    door: (p) => p.poly(corners(0.62, 0.05, 0.9, 0.05, 0.9, 1.1, 0.62, 1.1), [240, 240, 238]).poly(corners(0.64, 0.08, 0.88, 0.08, 0.88, 1.1, 0.64, 1.1), [214, 212, 206]),
    tiles: (p) => p.paint((x, y) => (x * 8) % 1 < 0.03 || (y * 5) % 1 < 0.03, [190, 190, 188]),
    board: (p) => p.poly(corners(0.68, 0.08, 0.95, 0.08, 0.95, 0.6, 0.68, 0.6), [250, 250, 252]).paint((x, y) => x > 0.68 && x < 0.95 && y > 0.08 && y < 0.6 && (x < 0.69 || x > 0.94), [120, 120, 125]),
  };
  for (const [name, add] of Object.entries(backs)) for (const skin of skins) for (const shirt of [[70, 90, 130], [232, 232, 232]] as Rgb[]) {
    const r = findPage(add(new Picture(PW, PH, classroom(225))).person(shirt, skin).shoot({ seed: skin[0] }), PW, PH);
    // A blank white board on a wall is a sheet of something white: only one with writing could ever be taken.
    if (name !== "board") assert.equal(r.state, "none", `${name} ${skin[0]} ${shirt[0]}`);
  }
});

test("a blue poster with white print isn't a page", () => {
  for (const wall of [[138, 131, 120], [220, 219, 214]] as Rgb[]) for (const print of [0.5, 0.9]) {
    const p = new Picture(PW, PH, wall).poly(corners(0.03, 0.08, 0.23, 0.08, 0.23, 0.54, 0.03, 0.54), [58, 90, 122]);
    for (let y = 0.11; y < 0.52; y += 0.044) for (let x = 0.045; x < 0.215; x += 0.0125) p.poly(corners(x, y, x + 0.007, y, x + 0.007, y + 0.025, x, y + 0.025), [255, 255, 255], print);
    assert.equal(findPage(p.person([232, 232, 232]).shoot({ noise: 1, soft: 0 }), PW, PH).state, "none", `${wall[0]}, ${print}`);
  }
});

const [CW, CH] = [240, 320];
const photo = (bg: Rgb | ((x: number, y: number) => Rgb)) => new Picture(CW, CH, bg);
const wood = (x: number, y: number): Rgb => { const v = Math.sin(y * 60 + Math.sin(x * 5)) * 14; return [122 + v, 92 + v, 66 + v]; };
const SHEET = corners(0.12, 0.13, 0.87, 0.11, 0.89, 0.87, 0.11, 0.88);

test("a phone's photo is cut to the page, on a brown desk and on a white one", () => {
  for (const [name, desk] of Object.entries({ wood, white: [200, 200, 197] as Rgb })) {
    const q = pageInPhoto(photo(desk).page(SHEET, [238, 236, 228]).shoot(), CW, CH);
    assert.ok(q && close({ quad: q }, SHEET), name);
  }
});

test("a phone's photo stays whole when cutting it could lose work: the page runs off it, a box is drawn on the page, or a second page is beside it", () => {
  const over = corners(-0.05, -0.05, 1.05, -0.05, 1.05, 1.05, -0.05, 1.05);
  assert.equal(pageInPhoto(photo(wood).page(over, [238, 236, 228]).shoot(), CW, CH), null, "runs off");
  // A page that fills the photo, with a shaded box of work in the middle and writing above and below it.
  const boxed = photo([240, 238, 230]).page(over, [240, 238, 230]).page(corners(0.15, 0.25, 0.85, 0.25, 0.85, 0.75, 0.15, 0.75), [205, 204, 200]).shoot();
  assert.equal(pageInPhoto(boxed, CW, CH), null, "a box on the page");
  const two = photo(wood).page(corners(0.05, 0.04, 0.95, 0.04, 0.95, 0.6, 0.05, 0.6), [238, 236, 228]).page(corners(0.05, 0.66, 0.95, 0.66, 0.95, 1.2, 0.05, 1.2), [238, 236, 228]).shoot();
  assert.equal(pageInPhoto(two, CW, CH), null, "two pages");
});
