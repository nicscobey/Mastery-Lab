import assert from "node:assert/strict";
import test from "node:test";
import { steadyJson, textMark } from "../text-mark";

test("the same text has the same mark, and a small change another", () => {
  assert.equal(textMark("<p>Welcome</p>"), textMark("<p>Welcome</p>"));
  const marks = ["", "<p>Welcome</p>", "<p>Welcomf</p>", "<p>welcome</p>", "<p>Wleocme</p>"].map(textMark);
  assert.equal(new Set(marks).size, marks.length);
});

test("a rubric read back from the database, its fields in another order, is the same", () => {
  assert.equal(textMark({ name: "Lab", rows: [{ title: "A", points: 2 }] }), textMark({ rows: [{ points: 2, title: "A" }], name: "Lab" }));
  assert.notEqual(textMark({ rows: ["a", "b"] }), textMark({ rows: ["b", "a"] }));
  assert.equal(steadyJson({ b: undefined, a: null }), '{"a":null}');
});
