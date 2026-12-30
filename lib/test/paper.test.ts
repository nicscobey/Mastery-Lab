import assert from "node:assert/strict";
import test from "node:test";
import { PAGE, paginate } from "@/lib/paper";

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
