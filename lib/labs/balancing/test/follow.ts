import assert from "node:assert/strict";
import { pretty, speciesOf, type EqId } from "../chem";
import { hintText, onStage } from "../stage";

/** Does what the second hint says. */
export function follow(eq: EqId, n: readonly number[]): number[] {
  const says = hintText({ ...onStage(eq, n), hint: 2 })!;
  if (says.includes("Double everything")) return n.map((k) => k * 2);
  const by = /divided by (\d+)/.exec(says);
  if (by) return n.map((k) => k / Number(by[1]));
  const list = speciesOf(eq).map((s) => pretty(s.formula));
  const told = says.slice(says.search(/Make it|Both reach/));
  const next = n.map((k, i) => {
    const m = [...told.matchAll(/(\d+|just one) ([A-Z(][A-Za-z₀-₉()]*)/g)].find((x) => x[2] === list[i]);
    return m ? (m[1] === "just one" ? 1 : Number(m[1])) : k;
  });
  assert.notDeepEqual(next, [...n], `${eq} ${n}: ${says}`);
  return next;
}
