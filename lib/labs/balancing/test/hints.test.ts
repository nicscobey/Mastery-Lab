import assert from "node:assert/strict";
import { test } from "node:test";
import { EQ_IDS, equationText, isSolved, ones, speciesOf } from "../chem";
import { hintText, onStage } from "../stage";
import { makeSteps } from "../steps";
import { follow } from "./follow";

const LOST = /then look again\.|Try changing/;
const guided = [...new Set(makeSteps(1).flatMap((s) => (s.need && s.load ? [s.load.eq] : [])))];

test("following “Show me how” balances every equation from one of each, always with a reason", () => {
  for (const eq of guided) {
    let n: readonly number[] = ones(eq);
    for (let k = 0; !isSolved(eq, n); k += 1) {
      assert.ok(k < 12, `${eq} never gets there: ${n}`);
      for (const hint of [1, 2] as const) assert.doesNotMatch(hintText({ ...onStage(eq, n), hint })!, LOST, `${eq} ${equationText(eq, n)}`);
      n = follow(eq, n);
    }
  }
});

test("it gets there from any small numbers a student might have tried", () => {
  for (const eq of EQ_IDS.filter((id) => guided.includes(id)))
    for (let code = 0; code < 4 ** speciesOf(eq).length; code += 1) {
      let n: readonly number[] = speciesOf(eq).map((_, i) => 1 + (Math.floor(code / 4 ** i) % 4));
      const from = `${eq} ${n}`;
      for (let k = 0; !isSolved(eq, n); k += 1) {
        assert.ok(k < 16, `${from} never gets there: ${n}`);
        n = follow(eq, n);
      }
    }
});
