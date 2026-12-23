import assert from "node:assert/strict";
import { test } from "node:test";
import { clampWidth, parseWidths, widthsCss } from "../column-widths";

test("widths stay between the narrowest and the widest; the columns that stay in view stop sooner", () => {
  assert.equal(clampWidth("item", 10), 104);
  assert.equal(clampWidth("item", 200.4), 200);
  assert.equal(clampWidth("item", 5000), 960);
  assert.equal(clampWidth("name", 5000), 480);
  assert.equal(clampWidth("total", 5000), 320);
});

test("what was kept: read back, and anything unreadable is left out", () => {
  assert.deepEqual(parseWidths(null), {});
  assert.deepEqual(parseWidths("not json"), {});
  assert.deepEqual(parseWidths("[1]"), {});
  assert.deepEqual(parseWidths("null"), {});
  assert.deepEqual(parseWidths('{"a":200,"b":"300","c":null,"name":9999}'), { a: 200, name: 480 });
});

test("rules: none without a width; the table's own width only once every column has one", () => {
  assert.equal(widthsCss(["name", "a"], {}), "");
  assert.equal(widthsCss(["name", "a"], { other: 200 }), "");
  const some = widthsCss(["name", "a", "b"], { a: 200 });
  assert.match(some, /th\[data-column="a"\]\{width:200px/);
  assert.doesNotMatch(some, /table-layout/);
  const all = widthsCss(["name", "a"], { name: 180, a: 200, other: 300 });
  assert.match(all, /--grades-name:min\(180px, 36vw\)/);
  assert.match(all, /table-layout:fixed;min-width:0;width:calc\(min\(180px, 36vw\) \+ 200px\)/);
  assert.doesNotMatch(all, /other|300/);
});
