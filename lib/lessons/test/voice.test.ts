import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { BALANCING_QUESTIONS } from "../balancing/questions";
import { PARTS } from "../play/balancing/parts";
import { LINES } from "../play/mole-ratios/lines";
import { clipName, WELCOME } from "../play/shell";
import { SAY } from "../play/steps/say";

/** Every line in a lesson made of steps: what each screen says, and each step of a watched example. */
function spoken(x: unknown, into: string[] = []): string[] {
  if (Array.isArray(x)) x.forEach((y) => spoken(y, into));
  else if (x && typeof x === "object")
    for (const [key, value] of Object.entries(x)) {
      if (typeof value === "string" && ["say", "in", "ok"].includes(key)) into.push(value);
      else spoken(value, into);
    }
  return into;
}
const missing = (lines: string[]) => lines.filter((line) => !existsSync(`public/lessons/audio/${clipName(line)}.mp3`));

test("every line of the mole ratios lesson is recorded", () => {
  const lines = Object.values(LINES) as string[];
  assert.ok(lines.length > 30);
  assert.deepEqual(missing([WELCOME, ...lines]), []);
});

test("every line of the balancing equations lesson is recorded", () => {
  const lines = [...(Object.values(SAY) as string[]), ...spoken(PARTS), ...spoken(BALANCING_QUESTIONS)];
  assert.ok(lines.length > 60);
  assert.deepEqual(missing(lines), []);
});
