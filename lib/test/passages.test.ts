import { strict as assert } from "node:assert";
import { test } from "node:test";
import { LONG_PASSAGE_CHARS, isLongPassage, passageBreaks } from "@/lib/passages";

const a = { id: "a", html: "<p>A</p>" };
const b = { id: "b", html: "<p>B</p>" };

test("a passage shows once before its run of questions", () => {
  const breaks = passageBreaks(["q1", "q2", "q3", "q4"], { q1: a, q2: a, q3: b, q4: b });
  assert.deepEqual(breaks, [a, null, b, null]);
});

test("questions on their own show no passage, and a split run shows it again", () => {
  const breaks = passageBreaks(["q1", "q2", "q3", "q4"], { q1: a, q3: a, q4: b });
  assert.deepEqual(breaks, [a, null, a, b]);
});

test("no passages, nothing shown", () => {
  assert.deepEqual(passageBreaks(["q1", "q2"], {}), [null, null]);
  assert.deepEqual(passageBreaks([], {}), []);
});

test("long passages: more than a screenful of text, or any table", () => {
  assert.equal(isLongPassage("<p>Short.</p>"), false);
  assert.equal(isLongPassage(`<p>${"x".repeat(LONG_PASSAGE_CHARS + 1)}</p>`), true);
  assert.equal(isLongPassage(`<p>${"x".repeat(LONG_PASSAGE_CHARS)}</p>`), false);
  assert.equal(isLongPassage("<table><tr><td>1</td></tr></table>"), true);
});
