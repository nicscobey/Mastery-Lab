import assert from "node:assert/strict";
import { test } from "node:test";
import { isRefused } from "../../core/model";
import { apply, initialBench, partsToRepeat, results, stepOf, written, type Bench, type CardAction } from "../../guided/engine";
import { EQ_IDS, MOST, atomsOf, equationText, isBalanced, isSolved, masses, mistake, order, piecesOf, solve, speciesOf, tally, type EqId } from "../chem";
import { balanceRules, hintText, onStage, resultText, type Stage, type StageAction } from "../stage";
import { PARTS, makeSteps, type LabStep } from "../steps";
import { ROOM, layoutOf, shapeOf, sizeOf } from "../window";

const act = (steps: LabStep[], b: Bench<Stage>, a: StageAction | CardAction) => apply(balanceRules, steps, b, a);
const must = (steps: LabStep[], b: Bench<Stage>, a: StageAction | CardAction): Bench<Stage> => {
  const r = act(steps, b, a);
  if (isRefused(r)) throw new Error(`${stepOf(steps, b)?.id}: ${a.type} refused: ${r.refused}`);
  return r.state;
};
/** Follows "Show me how" and nothing else. */
function byHints(steps: LabStep[], b0: Bench<Stage>): Bench<Stage> {
  let b = b0;
  const step = stepOf(steps, b)!;
  for (let i = 0; i < 60 && stepOf(steps, b)?.id === step.id; i += 1) {
    const { eq, n } = b.stage;
    const text = hintText({ ...b.stage, hint: 2 })!;
    if (/press React/i.test(text) && !/divided/.test(text)) b = must(steps, b, { type: "run" });
    else if (/divided/.test(text)) {
      const goal = solve(eq);
      const k = n.findIndex((x, j) => x > goal[j]);
      b = must(steps, b, { type: "less", i: k });
    } else {
      const m = /Make it (\d+) (.+?)( \(|\.$)/.exec(text)!;
      const k = speciesOf(eq).findIndex((s, j) => equationText(eq, n).length > 0 && m[2] === s.formula.replace(/\d+/g, (d) => [...d].map((c) => "₀₁₂₃₄₅₆₇₈₉"[+c]).join("")) && n[j] !== Number(m[1]));
      b = must(steps, b, { type: n[k] < Number(m[1]) ? "more" : "less", i: k });
    }
  }
  assert.notEqual(stepOf(steps, b)?.id, step.id, `hints never finish ${step.id}`);
  return b;
}
function doStep(steps: LabStep[], b0: Bench<Stage>, wrongFirst = false): Bench<Stage> {
  const s = stepOf(steps, b0)!;
  let b = must(steps, b0, { type: "load" });
  if (s.fields) {
    if (wrongFirst && !s.final) b = must(steps, b, { type: "how" });
    return must(steps, b, { type: "answer", given: Object.fromEntries(s.fields.map((f) => [f.id, f.right])) });
  }
  if (s.need!.to === "run") return must(steps, b, { type: "run" });
  if (s.need!.to === "subscript") return must(steps, b, { type: "subscript" });
  return byHints(steps, b);
}

test("every equation balances one way, in numbers that fit", () => {
  for (const id of EQ_IDS) {
    const n = solve(id);
    assert.ok(isSolved(id, n) && n.every((k) => k <= MOST), id);
    const [a, b] = masses(id, n);
    assert.ok(Math.abs(a - b) < 1e-6, `${id} mass`);
    // Counting groups as one gives the same answer as counting every atom.
    const split = tally(id, n).length;
    assert.ok(split > 0);
    const atoms: Record<string, number> = {};
    speciesOf(id).forEach((s, i) => atomsOf(s.formula).forEach((x) => (atoms[x] = (atoms[x] ?? 0) + (i < speciesOf(id).length - rightOf(id) ? n[i] : -n[i]))));
    assert.ok(Object.values(atoms).every((x) => x === 0), id);
    assert.ok(speciesOf(id).every((s) => s.name), `${id} names`);
  }
});
const rightOf = (id: EqId) => equationText(id, null).split(" → ")[1].split(" + ").length;

test("known answers", () => {
  const is: [EqId, string][] = [["magnesium", "2,1,2"], ["propane", "1,5,3,4"], ["alumina", "4,3,2"], ["sulfide", "2,3,2,2"], ["chlorate", "2,2,3"], ["lead", "3,2,1,6"], ["roasting", "4,7,2,4"], ["butadiene", "2,11,8,6"], ["sulfate", "1,3,3,2"], ["ethane", "2,7,4,6"], ["neutral", "1,2,1,2"]];
  for (const [id, n] of is) assert.equal(solve(id).join(), n);
  assert.deepEqual(order("propane"), ["C", "H", "O"]);
  assert.deepEqual(piecesOf("Ca(NO3)2"), ["Ca", "NO3", "NO3"]);
});

test("every shape has the formula's atoms", () => {
  for (const id of EQ_IDS) for (const { formula } of speciesOf(id)) assert.deepEqual(shapeOf(formula).spots.map((s) => s.piece).sort(), piecesOf(formula).sort(), formula);
});

test("balls stay in the window, don't pile up, and go to their own kind", () => {
  for (const id of EQ_IDS)
    for (const n of [speciesOf(id).map(() => 1), solve(id), speciesOf(id).map(() => MOST)]) {
      const { r, balls, outlines } = layoutOf(id, n);
      assert.ok(r > 0.0035, `${id} ${n} too small: ${r}`);
      for (const b of [...balls, ...outlines]) {
        const s = sizeOf(b.piece) * r;
        assert.ok(Math.abs(b.x) - s >= ROOM.near - 0.001 && Math.abs(b.x) + s <= ROOM.far + 0.001 && b.y - s >= ROOM.bottom - 0.001 && b.y + s <= ROOM.top + 0.001, `${id} ${n} outside`);
      }
      const went = balls.filter((b) => b.to !== null);
      assert.ok(went.every((b) => outlines[b.to!].piece === b.piece));
      assert.equal(new Set(went.map((b) => b.to)).size, went.length);
      assert.equal(isBalanced(id, n), went.length === balls.length && outlines.every((o) => o.filled), id);
      for (const [i, b] of balls.entries()) for (const c of balls.slice(i + 1)) if (b.key.split("-").slice(0, 2).join() !== c.key.split("-").slice(0, 2).join()) assert.ok(Math.hypot(b.x - c.x, b.y - c.y) >= (sizeOf(b.piece) + sizeOf(c.piece)) * r * 0.98, `${id} ${n} particles touch`);
    }
});

test("the whole run can be done, for many seeds, and Show me how always finishes a step", () => {
  for (let seed = 1; seed <= 150; seed += 1)
    for (const how of [false, true]) {
      const steps = makeSteps(seed);
      let b = initialBench<Stage>(balanceRules.start);
      while (stepOf(steps, b)) b = doStep(steps, b, how);
      assert.ok(results(steps, b).every((r) => r.right));
      assert.equal(steps.filter((s) => s.again).every((s) => !!b.answers[s.id]), how);
      assert.equal(partsToRepeat(steps, b).length > 0, how);
    }
});

test("fields are sound: the right answer is on the card, help never fails", () => {
  for (let seed = 1; seed <= 150; seed += 1)
    for (const s of makeSteps(seed)) {
      assert.ok(PARTS.some((p) => p.id === s.part) && (!s.final || s.tests));
      for (const f of s.fields ?? []) {
        if (f.kind === "choice") {
          assert.equal(f.choices.filter((c) => c === f.right).length, 1, `${s.id}.${f.id}`);
          assert.equal(new Set(f.choices).size, f.choices.length);
          for (const c of f.choices) assert.ok(f.help(c).length > 10);
        } else if (f.kind === "number") assert.match(f.right, /^\d{1,2}$/);
        const words = [f.how ?? f.help(""), f.help(f.kind === "equation" ? "1,1,1,1".slice(0, f.parts.length * 2 - 1) : "7"), written(f, f.right)].join(" ");
        assert.ok(!/undefined|NaN|null|\bmaster/i.test(words), `${s.id}.${f.id}: ${words}`);
      }
    }
});

test("an equation on a card: empty means 1, a multiple is caught, letters are refused", () => {
  const steps = makeSteps(1);
  let b = initialBench<Stage>(balanceRules.start);
  while (stepOf(steps, b)!.id !== "order-card") b = doStep(steps, b);
  b = must(steps, b, { type: "load" });
  assert.deepEqual((act(steps, b, { type: "answer", given: { equation: ",,," } }) as { refused: string }).refused, "blank");
  assert.deepEqual((act(steps, b, { type: "answer", given: { equation: "1,x,3,2" } }) as { refused: string }).refused, "not_a_number");
  assert.deepEqual((act(steps, b, { type: "answer", given: { equation: "0,4,3,2" } }) as { refused: string }).refused, "not_a_number");
  const twice = must(steps, b, { type: "answer", given: { equation: "2,8,6,4" } });
  assert.match(twice.answers["order-card"].equation.help!, /divided by 2/);
  assert.equal(stepOf(steps, twice)!.id, "order-card");
  assert.notEqual(stepOf(steps, must(steps, b, { type: "answer", given: { equation: ",4,3,2" } }))!.id, "order-card");
});

test("what React says", () => {
  assert.equal(resultText(onStage("magnesium")), "1 O atom has nowhere to go.");
  assert.match(resultText(onStage("propane")), /2 C atoms and 6 H atoms have nowhere to go\. The products still need 1 O atom/);
  assert.match(resultText(onStage("water", [4, 2, 4])), /divided by 2/);
  assert.match(resultText(onStage("water", [2, 1, 2])), /balanced/);
  assert.equal(mistake("water", [2, 1, 2]), null);
});

test("the bench keeps to the task", () => {
  const steps = makeSteps(1);
  let b = must(steps, initialBench<Stage>(balanceRules.start), { type: "load" });
  assert.ok(isRefused(act(steps, b, { type: "more", i: 0 })));
  while (stepOf(steps, b)!.id !== "propane-c") b = doStep(steps, b);
  b = must(steps, b, { type: "load" });
  assert.ok(isRefused(act(steps, b, { type: "more", i: 1 })));
  assert.ok(isRefused(act(steps, b, { type: "double" })));
  assert.ok(isRefused(act(steps, b, { type: "less", i: 2 })));
  // Running too soon is allowed: it shows what's wrong, and doesn't finish anything.
  assert.equal(stepOf(steps, must(steps, b, { type: "run" }))!.id, "propane-c");
});
