import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanHandInSettings } from "../clean-settings";
import { parseScore } from "../grader";
import { cleanRubric } from "../hand-in/settings";
import { validPoints } from "../star-extra-credit";
import { pointsProblem } from "../test-rules";
import { atMostTwoDecimals } from "../two-decimals";

/** Every score in hundredths, as a teacher types it: "0.00" to "10.00". */
const typed = Array.from({ length: 1001 }, (_, i) => (i / 100).toFixed(2));
/** "0.001" to "9.999", without those that end in 0. */
const threeDecimals = Array.from({ length: 10_000 }, (_, i) => (i / 1000).toFixed(3)).filter((t) => !t.endsWith("0"));

test("every number of hundredths up to 1000 has at most two decimals; a third is one too many", () => {
  for (let i = 0; i <= 100_000; i++) assert.ok(atMostTwoDecimals(Number((i / 100).toFixed(2))), String(i / 100));
  for (const t of threeDecimals) assert.ok(!atMostTwoDecimals(Number(t)), t);
  for (const n of [NaN, Infinity, 0.1 + 0.2, 999.999]) assert.ok(!atMostTwoDecimals(n), String(n));
});

test("a typed score: all 1,001 from 0 to 10 are taken as typed, and three decimals are refused", () => {
  for (const t of typed) assert.deepEqual(parseScore(t, 10), { ok: true, value: Number(t) }, t);
  for (const t of threeDecimals) assert.deepEqual(parseScore(t, 10), { ok: false, message: "Use at most 2 decimals." }, t);
});

test("what work, a rubric row, a question and star extra credit are worth: the same", () => {
  const takes: Record<string, (n: number) => boolean> = {
    work: (n) => !("error" in cleanHandInSettings({ points: n })),
    row: (n) => Array.isArray(cleanRubric([{ title: "Row", points: n }])),
    question: (n) => pointsProblem(n) === null,
    stars: validPoints,
  };
  for (const [what, ok] of Object.entries(takes)) {
    for (const t of typed.slice(1)) assert.ok(ok(Number(t)), `${what}: ${t}`);
    for (const t of threeDecimals) assert.ok(!ok(Number(t)), `${what}: ${t}`);
    assert.ok(!ok(0), what);
  }
});
