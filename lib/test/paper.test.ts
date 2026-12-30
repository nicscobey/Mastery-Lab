import assert from "node:assert/strict";
import test from "node:test";
import { cutSlide, PAGE, paginate } from "@/lib/paper";

const inside = PAGE.height - 2 * PAGE.margin;
/** Pieces one under another from the top margin. */
const stack = (heights: number[], headings: number[] = []) => {
  let top = PAGE.margin;
  const pieces = heights.map((height, i) => {
    const p = { top, height, withNext: headings.includes(i) };
    top += height;
    return p;
  });
  return { pieces, bottom: top };
};

test("one page when it fits, to the last dot", () => {
  const { pieces, bottom } = stack([inside / 2, inside / 2]);
  assert.deepEqual(paginate(pieces, bottom, 20), { pushes: [0, 0], sheets: [{ top: 0, height: PAGE.height }] });
});
test("what doesn't fit starts the next page, and what follows goes with it", () => {
  const { pieces, bottom } = stack([600, 600, 100]);
  const { pushes, sheets } = paginate(pieces, bottom, 20);
  assert.deepEqual(sheets, [{ top: 0, height: PAGE.height }, { top: PAGE.height + 20, height: PAGE.height }]);
  // The second starts at the next page's margin; the third needs nothing more.
  assert.equal(pieces[1].top + pushes[1], PAGE.height + 20 + PAGE.margin);
  assert.equal(pushes[2], 0);
});
test("a heading isn't last on a page", () => {
  const { pieces, bottom } = stack([900, 30, 200], [1]);
  const { pushes } = paginate(pieces, bottom, 20);
  assert.ok(pushes[1] > 0);
  assert.equal(pushes[2], 0);
});
test("something taller than a page gets a longer sheet, and the next page comes after it", () => {
  const { pieces, bottom } = stack([100, 1500, 100]);
  const { pushes, sheets } = paginate(pieces, bottom, 20);
  assert.equal(sheets.length, 3);
  assert.equal(sheets[1].height, 1500 + 2 * PAGE.margin);
  assert.equal(pieces[2].top + pushes[1] + pushes[2], sheets[2].top + PAGE.margin);
});

test("a slide longer than a sheet is cut under a line, never through one", () => {
  const lines = Array.from({ length: 100 }, (_, i) => ({ top: 60 + i * 30, bottom: 85 + i * 30 }));
  const tall = 60 + 100 * 30 + 40;
  const parts = cutSlide(lines, tall, 1000);
  assert.equal(parts.length, 4);
  let top = 0;
  for (const p of parts) {
    assert.equal(p.top, top);
    assert.ok(p.height <= 1000);
    assert.ok(lines.every((l) => l.bottom <= p.top || l.top >= p.top || p.top === 0));
    top += p.height;
  }
  assert.equal(top, tall);
});

test("two columns: cut where neither one's line is crossed; a picture taller than a sheet is cut through", () => {
  assert.deepEqual(cutSlide([{ top: 0, bottom: 90 }, { top: 0, bottom: 50 }, { top: 60, bottom: 110 }, { top: 120, bottom: 150 }], 150, 115), [
    { top: 0, height: 110 },
    { top: 110, height: 40 },
  ]);
  assert.deepEqual(cutSlide([{ top: 0, bottom: 250 }], 250, 100).map((p) => p.height), [100, 100, 50]);
  assert.deepEqual(cutSlide([], 727, 1000), [{ top: 0, height: 727 }]);
});

test("a table's rows touch: cut between them, and in a row taller than a sheet between its lines", () => {
  const rows = Array.from({ length: 60 }, (_, i) => ({ top: 80 + i * 33.4, bottom: 80 + (i + 1) * 33.4 }));
  const parts = cutSlide([{ top: 10, bottom: 50 }, ...rows], 80 + 60 * 33.4 + 40, 1000);
  assert.equal(parts.length, 3);
  for (const p of parts.slice(1)) assert.ok(rows.some((r) => Math.abs(r.top - p.top) < 0.01));
  const inRow = Array.from({ length: 10 }, (_, i) => ({ top: 5 + i * 30, bottom: 30 + i * 30 }));
  assert.deepEqual(cutSlide([{ top: 0, bottom: 305 }, ...inRow], 305, 100).map((p) => p.top), [0, 90, 180, 270]);
});
