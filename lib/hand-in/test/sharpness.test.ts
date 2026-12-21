// The sharpness check (lib/hand-in/sharpness.ts) against the fixture photos
// of handwriting (lib/hand-in/test/make-fixtures.mjs): each fixture's
// grayscale copy, made the way the app makes it, must land on the right side
// of the Normal and Relaxed bars.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { analysisSize, measure, meterValue, pageProblem, problemText, toGray } from "../sharpness";

const dir = path.join(import.meta.dirname, "fixtures");

function fixture(name: string) {
  const buf = zlib.gunzipSync(fs.readFileSync(path.join(dir, `${name}.pgm.gz`)));
  const head = buf.subarray(0, 20).toString("latin1").match(/^P5\n(\d+) (\d+)\n255\n/);
  assert.ok(head, name);
  const [w, h] = [Number(head[1]), Number(head[2])];
  return measure(new Uint8Array(buf.subarray(head[0].length)), w, h);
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
  "blurry-2": { normal: "blurry", relaxed: "blurry" },
  "dark-2": { normal: "dark", relaxed: null },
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

test("the measure: flat images have no edges; edges score; brightness is the mean", () => {
  const flat = new Uint8Array(100).fill(200);
  assert.deepEqual(measure(flat, 10, 10), { sharpness: 0, brightness: 200 });
  const stripes = new Uint8Array(100).map((_, i) => (i % 2 ? 255 : 0));
  assert.ok(measure(stripes, 10, 10).sharpness > 10_000);
  assert.equal(measure(new Uint8Array(4), 2, 2).sharpness, 0);
  const gray = toGray(new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255]), 2, 1);
  assert.deepEqual([...gray].map((g) => Math.round(g)), [255, 0]);
});

test("words, the meter and the analysis size", () => {
  assert.equal(problemText("blurry", 3), "Too blurry to read. Retake page 3");
  assert.equal(problemText("dark", 1), "Too dark to read. Retake page 1");
  assert.equal(meterValue({ sharpness: 50, brightness: 150 }, "normal"), 0.25);
  assert.equal(meterValue({ sharpness: 500, brightness: 150 }, "normal"), 1);
  assert.equal(meterValue({ sharpness: 0, brightness: 0 }, "off"), 1);
  assert.deepEqual(analysisSize(3024, 4032), { width: 480, height: 640 });
  assert.deepEqual(analysisSize(300, 200), { width: 300, height: 200 });
});
