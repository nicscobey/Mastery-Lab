import assert from "node:assert/strict";
import { test } from "node:test";
import { clampRect, defaultMode, defaultRect, dockWidth, layoutKey, moveBy, parseLayout } from "../student-tools";

const screen = { w: 1440, h: 900 };

test("windows dock side by side under 1280 px and float from 1280 px", () => {
  assert.equal(defaultMode(1279), "side");
  assert.equal(defaultMode(1280), "float");
  assert.equal(defaultMode(390), "side");
  assert.equal(dockWidth(390), 390, "phones: the dock is the whole width");
  assert.equal(dockWidth(1000), 400);
  assert.equal(dockWidth(700), 320, "never narrower than 320 px");
  assert.equal(dockWidth(2000), 560, "never wider than 560 px");
});

test("first positions: the calculator at the right, sheets cascading from the left", () => {
  const calc = defaultRect("calculator", 0, screen, "scientific");
  assert.equal(calc.x + calc.w, screen.w - 24);
  const basic = defaultRect("calculator", 0, screen, "basic");
  assert.ok(basic.w < calc.w);
  const a = defaultRect("sheet", 0, screen);
  const b = defaultRect("sheet", 1, screen);
  assert.equal(b.x - a.x, 32);
  assert.equal(b.y - a.y, 32);
  assert.ok(a.w <= 900 && a.h <= 680);
  // Below a header whose buttons wrapped to a second row.
  assert.equal(defaultRect("sheet", 0, screen, "scientific", 140).y, 140);
  assert.equal(defaultRect("calculator", 0, screen, "basic", 140).y, 140);
  const low = defaultRect("sheet", 0, { w: 1280, h: 720 }, "scientific", 140);
  assert.ok(low.y + low.h <= 720, "fits below the header");
  for (let i = 0; i < 6; i += 1) {
    const r = defaultRect("sheet", i, { w: 1280, h: 720 }, "scientific", 140);
    assert.ok(r.y + r.h <= 720, `sheet ${i} fits on screen`);
  }
});

test("a window's title bar always stays on screen", () => {
  const off = clampRect({ x: -2000, y: -50, w: 600, h: 400 }, screen);
  assert.ok(off.x + off.w >= 120, "some of it still shows at the left");
  assert.equal(off.y, 0);
  const far = clampRect({ x: 5000, y: 5000, w: 600, h: 400 }, screen);
  assert.equal(far.x, screen.w - 120);
  assert.equal(far.y, screen.h - 44);
  const huge = clampRect({ x: 0, y: 0, w: 5000, h: 5000 }, screen);
  assert.deepEqual([huge.w, huge.h], [screen.w, screen.h]);
  const tiny = clampRect({ x: 0, y: 0, w: 10, h: 10 }, screen);
  assert.deepEqual([tiny.w, tiny.h], [320, 240]);
});

test("Alt+arrow moves a window one step; other keys don't", () => {
  const r = { x: 100, y: 100, w: 400, h: 300 };
  assert.deepEqual(moveBy(r, "ArrowRight", screen), { ...r, x: 124 });
  assert.deepEqual(moveBy(r, "ArrowUp", screen), { ...r, y: 76 });
  assert.equal(moveBy(r, "Enter", screen), null);
});

test("stored layouts: bad data is dropped, never thrown", () => {
  assert.deepEqual(parseLayout(null), { windows: {} });
  assert.deepEqual(parseLayout("{nope"), { windows: {} });
  assert.deepEqual(parseLayout('"text"'), { windows: {} });
  const good = parseLayout(
    JSON.stringify({ mode: "side", windows: { calculator: { rect: { x: 1, y: 2, w: 300, h: 400 } }, solubility: { rect: { x: "a" } } } }),
  );
  assert.equal(good.mode, "side");
  assert.deepEqual(good.windows.calculator, { rect: { x: 1, y: 2, w: 300, h: 400 } });
  assert.deepEqual(good.windows.solubility, {});
  assert.equal(parseLayout(JSON.stringify({ mode: "sideways", windows: {} })).mode, undefined);
  assert.equal(layoutKey("practice:abc"), "stemwise:tools:practice:abc");
});
