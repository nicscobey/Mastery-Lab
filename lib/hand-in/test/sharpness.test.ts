// The sharpness check (lib/hand-in/sharpness.ts) against the fixture photos
// of handwriting (lib/hand-in/test/make-fixtures.mjs): the middle of each, at
// the size the app measures (make-parts.mjs), must land on the right side of
// the Normal and Relaxed bars.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { analysisSize, measure, meterValue, pageProblem, PHOTO_BRIGHTNESS, problemText, toGray } from "../sharpness";

const dir = path.join(import.meta.dirname, "fixtures");

function fixture(name: string) {
  const m = measure(new Uint8Array(zlib.gunzipSync(fs.readFileSync(path.join(dir, `${name}.part.gz`)))), 480, 480, 0, true);
  return { ...m, brightness: m.brightness * PHOTO_BRIGHTNESS };
}

// What each should be: null = fine; "blurry" or "dark" = refused at that level.
const EXPECTED: Record<string, { normal: string | null; relaxed: string | null }> = {
  "sharp-1": { normal: null, relaxed: null },
  "sharp-2": { normal: null, relaxed: null },
  "sharp-3": { normal: null, relaxed: null },
  "sharp-4": { normal: null, relaxed: null },
  "soft-1": { normal: null, relaxed: null },
  "dim-1": { normal: null, relaxed: null },
  "blurry-1": { normal: "blurry", relaxed: null },
  "shaky-1": { normal: "blurry", relaxed: null },
  // A hand that paused partway: the strokes are still steep, with a smear beside them.
  "paused-1": { normal: "blurry", relaxed: null },
  "blurry-2": { normal: "blurry", relaxed: "blurry" },
  "dark-2": { normal: "dark", relaxed: null },
  // A page of close writing on a keyboard that's in focus: the page is what counts.
  "sharp-desk": { normal: null, relaxed: null },
  "blurry-desk": { normal: "blurry", relaxed: null },
  "dark-1": { normal: "dark", relaxed: "dark" },
};

test("every fixture lands on the right side of the Normal and Relaxed bars; Off lets everything through", () => {
  for (const [name, want] of Object.entries(EXPECTED)) {
    const m = fixture(name);
    assert.equal(pageProblem(m, "normal"), want.normal, `${name} at Normal (sharpness ${m.sharpness.toFixed(0)}, brightness ${m.brightness.toFixed(0)})`);
    assert.equal(pageProblem(m, "relaxed"), want.relaxed, `${name} at Relaxed`);
    assert.equal(pageProblem(m, "off"), null);
  }
});

/** Upright strokes, 3 px wide and `gap` apart, blurred `blur` times (each pass a 1 2 1 blur, across only when `shake`). */
function strokes({ gap = 16, ink = 60, blur = 0, shake = false, size = 240 }) {
  let g = new Float32Array(size * size).fill(230);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (x % gap < 3 || y % (gap * 2) < 3) g[y * size + x] = ink;
  for (let pass = 0; pass < blur; pass += 1) for (const o of shake ? [1] : [1, size]) {
    const to = g.slice();
    for (let i = size; i < g.length - size; i += 1) to[i] = (g[i - o] + 2 * g[i] + g[i + o]) / 4;
    g = to;
  }
  return measure(g, size, size).sharpness;
}

test("only blur lowers it: not faint ink, or how much is written", () => {
  const sharp = strokes({});
  assert.ok(sharp > 200, `sharp ${sharp}`);
  for (const [name, s] of Object.entries({ faint: strokes({ ink: 160 }), crowded: strokes({ gap: 10 }), sparse: strokes({ gap: 40 }) }))
    assert.ok(s > sharp * 0.7 && s < sharp * 1.4, `${name} ${s} vs ${sharp}`);
  for (const [name, s] of Object.entries({ blurry: strokes({ blur: 14 }), crowded: strokes({ blur: 14, gap: 10 }), dark: strokes({ blur: 14, ink: 5 }) }))
    assert.ok(s < 100, `${name} ${s}`);
});

test("a photo shaken one way is blurry, though its strokes the other way are sharp", () => {
  assert.ok(strokes({ blur: 24, shake: true }) < 100);
});

test("the shaken photo is well past the bar, and the sharp ones nowhere near it", () => {
  assert.ok(fixture("paused-1").sharpness < 70, `paused ${fixture("paused-1").sharpness}`);
  for (const name of ["sharp-1", "sharp-2", "sharp-3", "sharp-4", "sharp-desk"]) assert.ok(fixture(name).sharpness > 200, `${name} ${fixture(name).sharpness}`);
});

test("the smear is only looked for in photos; close graph paper isn't one", () => {
  const paused = new Uint8Array(zlib.gunzipSync(fs.readFileSync(path.join(dir, "paused-1.part.gz"))));
  assert.ok(measure(paused, 480, 480, 0).sharpness > 100, "the strokes alone look sharp: a live camera isn't held to the smear");
  const sharp = new Uint8Array(zlib.gunzipSync(fs.readFileSync(path.join(dir, "sharp-1.part.gz"))));
  for (const gap of [12, 15, 18, 29]) {
    const grid = sharp.map((v, i) => (i % 480 % gap < 1 || ((i / 480) | 0) % gap < 1 ? v * 0.6 : v));
    const s = measure(grid, 480, 480, 0, true).sharpness;
    assert.ok(s > 150, `lines ${gap} apart: ${s}`);
  }
});

test("the measure: a blank page has nothing sharp; brightness is the mean; the edge can be left out", () => {
  const flat = new Uint8Array(100).fill(200);
  assert.deepEqual(measure(flat, 10, 10), { sharpness: 0, brightness: 200 });
  assert.equal(measure(new Uint8Array(4), 2, 2).sharpness, 0);
  const ring = new Uint8Array(100).map((_, i) => (i % 10 < 2 || i % 10 > 7 || i < 20 || i >= 80 ? 0 : 200));
  assert.equal(measure(ring, 10, 10, 0.2).brightness, 200);
  const gray = toGray(new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255]), 2, 1);
  assert.deepEqual([...gray].map((g) => Math.round(g)), [255, 0]);
});

test("words, the meter and the analysis size", () => {
  assert.equal(problemText("blurry", 3), "Too blurry to read. Retake page 3");
  assert.equal(problemText("dark", 1), "Too dark to read. Retake page 1");
  assert.equal(meterValue({ sharpness: 50, brightness: 150 }, "normal"), 0.25);
  assert.equal(meterValue({ sharpness: 500, brightness: 150 }, "normal"), 1);
  assert.equal(meterValue({ sharpness: 0, brightness: 0 }, "off"), 1);
  assert.deepEqual(analysisSize(3024, 4032), { width: 960, height: 1280 });
  assert.deepEqual(analysisSize(300, 200), { width: 300, height: 200 });
});
