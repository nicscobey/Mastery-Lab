import assert from "node:assert/strict";
import { test } from "node:test";
import { isRefused } from "../../core/model";
import { apply, initialBench, partsToRepeat, results, stepOf, type Bench, type CardAction } from "../../guided/engine";
import { FREE_HALOGENS, FREE_METALS, SOLUTION_IDS, chargeOf, compound, elementOf, equationText, forHalogens, isAbove, pairKey, react, type ElementId, type SolutionId } from "../chem";
import { displaysOf, metalRules, onStage, type Stage, type StageAction } from "../stage";
import { PARTS, dipFacts, makeSteps, type LabStep } from "../steps";
import { FACE, RADIUS, settled, viewOf } from "../surface";
import { TANK } from "../../guided/tank";

const PAIRS = SOLUTION_IDS.flatMap((s) => (forHalogens(s) ? FREE_HALOGENS : FREE_METALS).filter((e) => react(e, s).other !== e).map((e) => [e, s] as [ElementId, SolutionId]));
const start = () => initialBench<Stage>(metalRules.start);
const act = (steps: LabStep[], b: Bench<Stage>, a: StageAction | CardAction) => apply(metalRules, steps, b, a);
const must = (steps: LabStep[], b: Bench<Stage>, a: StageAction | CardAction): Bench<Stage> => {
  const r = act(steps, b, a);
  if (isRefused(r)) throw new Error(`${stepOf(steps, b)?.id}: ${a.type} refused: ${r.refused}`);
  return r.state;
};
const allRight = (s: LabStep) => Object.fromEntries(s.fields!.map((f) => [f.id, f.right]));
function doStep(steps: LabStep[], b0: Bench<Stage>, answer = allRight): Bench<Stage> {
  const s = stepOf(steps, b0)!;
  let b = must(steps, b0, { type: "load" });
  if (s.fields) return must(steps, b, { type: "answer", given: answer(s) });
  const n = s.need!;
  if (n.to === "dip") return must(steps, b, { type: "dip", id: n.element });
  for (const id of n.solutions) {
    b = must(steps, b, { type: "beaker", id });
    for (const e of n.elements) b = must(steps, b, { type: "dip", id: e });
  }
  return b;
}
function play(seed: number, answer = allRight) {
  const steps = makeSteps(seed);
  let b = start();
  for (let s = stepOf(steps, b); s; s = stepOf(steps, b)) {
    b = doStep(steps, b, answer);
    assert.ok(b.done.includes(s.id), `${s.id} is done`);
  }
  return { steps, b };
}

test("a perfect run finishes every step with full marks, for every seed", () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const { steps, b } = play(seed);
    assert.equal(b.done.length, steps.length);
    assert.equal(results(steps, b).length, 11);
    assert.ok(results(steps, b).every((x) => x.right));
    assert.deepEqual(partsToRepeat(steps, b), []);
  }
});

test("what reacts follows the class's activity series, and the notes' examples agree", () => {
  const says = (e: ElementId, s: SolutionId) => react(e, s).reacts;
  assert.deepEqual([says("Fe", "CuSO4"), says("Zn", "CuSO4"), says("Cu", "ZnSO4"), says("Ag", "HCl"), says("Mg", "HCl"), says("Cl", "KBr"), says("I", "KBr"), says("Br", "KCl"), says("Br", "NaF")], [true, true, false, false, true, true, false, false, false]);
  assert.ok(isAbove("Mg", "Al") && isAbove("Ni", "Sn") && isAbove("Pb", "H") && isAbove("H", "Cu"));
});

test("equations are balanced, in lowest terms", () => {
  assert.equal(equationText(react("Al", "NiNO32")), "2 Al(s) + 3 Ni(NO₃)₂(aq) → 2 Al(NO₃)₃(aq) + 3 Ni(s)");
  assert.equal(equationText(react("Mg", "AgNO3")), "Mg(s) + 2 AgNO₃(aq) → Mg(NO₃)₂(aq) + 2 Ag(s)");
  assert.equal(equationText(react("Al", "HCl")), "2 Al(s) + 6 HCl(aq) → 2 AlCl₃(aq) + 3 H₂(g)");
  assert.equal(equationText(react("Br", "NaI")), "Br₂(aq) + 2 NaI(aq) → 2 NaBr(aq) + I₂(aq)");
  assert.equal(equationText(react("Al", "CuSO4")), "2 Al(s) + 3 CuSO₄(aq) → Al₂(SO₄)₃(aq) + 3 Cu(s)");
  for (const [e, s] of PAIRS) {
    const r = react(e, s);
    const count: Record<string, number> = {};
    const add = (id: string, n: number) => (count[id] = (count[id] ?? 0) + n);
    const two = (id: ElementId) => (elementOf(id).diatomic ? 2 : 1);
    add(e, r.n[0] * two(e));
    add(r.solution.cation, r.n[1] * r.solution.cations);
    add(r.solution.anion, r.n[1] * r.solution.anions);
    add(r.made.cation, -r.n[2] * r.made.cations);
    add(r.made.anion, -r.n[2] * r.made.anions);
    add(r.other, -r.n[3] * two(r.other));
    assert.ok(Object.values(count).every((n) => n === 0), `${e} ${s}`);
    assert.equal(r.electrons, r.n[3] * two(r.other) * Math.abs(chargeOf(r.other)), `${e} ${s}: electrons given are taken`);
  }
});

test("the mysteries leave the notes', the problem set's and the lab's own reactions alone", () => {
  const taken = new Set(["Fe+CuSO4", "Al+CuSO4", "Al+FeCl3", "Fe+CuCl2", "Cu+AgNO3", "Zn+HCl", "Cu+HCl", "Mg+NiCl2", "Cl+KBr", "Cl+KI", "Br+KCl", "Cl+NaBr", "Zn+CuSO4"]);
  for (let seed = 1; seed <= 80; seed += 1) {
    const steps = makeSteps(seed);
    const own = new Set(steps.filter((s) => !s.final).flatMap((s) => [s.need?.to === "dip" ? pairKey(s.need.element, s.need.solution) : "", s.prove?.element ? pairKey(s.prove.element, s.prove.solution) : ""]));
    for (const s of steps.filter((x) => x.final))
      for (const st of [s.load, s.prove]) if (st?.element && s.id !== "mystery-acid") assert.ok(!taken.has(pairKey(st.element, st.solution)) && !own.has(pairKey(st.element, st.solution)), `${s.id} ${st.element} ${st.solution}`);
  }
});

test("every wrong choice gets help that gives the right answer, and nothing reads as broken", () => {
  const broken = /undefined|\bNaN\b|—|\.\.|\bnull\b/;
  for (let seed = 1; seed <= 60; seed += 1)
    for (const s of makeSteps(seed)) {
      for (const t of [s.task, s.ask ?? "", s.line.text, ...s.say.map((l) => l.text), ...(s.then ?? []).map((l) => l.text)]) assert.doesNotMatch(t, broken, s.id);
      for (const f of s.fields ?? []) {
        if (f.kind === "choice") {
          assert.ok(f.choices.includes(f.right), `${s.id}.${f.id}: ${f.right}`);
          assert.equal(new Set(f.choices).size, f.choices.length, `${s.id}.${f.id}: ${f.choices.join(" / ")}`);
        }
        const tries = !("choices" in f) ? ["1", "2", "3", "6"] : f.kind === "many" ? [f.choices[0], f.choices.join("|")] : f.choices;
        for (const t of ["", ...tries.filter((x) => x !== f.right)]) {
          assert.ok(f.help(t).length > 20, `${s.id}.${f.id}`);
          assert.doesNotMatch(f.help(t), broken, `${s.id}.${f.id}: ${f.help(t)}`);
          if (f.kind === "number") assert.match(f.help(t), new RegExp(`\\b${f.right}\\b`), `${s.id}.${f.id}: ${f.help(t)}`);
        }
      }
    }
});

test("electrons are only in the picture: no question or help mentions them, since redox comes later", () => {
  for (let seed = 1; seed <= 60; seed += 1)
    for (const s of makeSteps(seed)) for (const f of s.fields ?? []) for (const t of [s.task, s.ask ?? "", s.line.text, f.label, ...("choices" in f ? f.choices : ["1", "3"]).flatMap((c) => [c, f.help(c)])]) assert.doesNotMatch(t, /electron|e⁻|oxid|redox/i, `${s.id}: ${t}`);
});

test("the right choice isn't always in the same place", () => {
  const at = new Set<number>();
  for (let seed = 1; seed <= 40; seed += 1) for (const f of makeSteps(seed).filter((s) => s.final).flatMap((s) => s.fields!)) if (f.kind === "choice" && f.choices.length === 3) at.add(f.choices.indexOf(f.right));
  assert.deepEqual([...at].sort(), [0, 1, 2]);
  const reacts = Array.from({ length: 40 }, (_, seed) => makeSteps(seed).find((s) => s.id === "mystery-reacts")!.fields![0].right);
  assert.equal(new Set(reacts).size, 2, "sometimes it reacts, sometimes not");
});

test("the bench says no, and why", () => {
  const steps = makeSteps(1);
  let b = start();
  while (stepOf(steps, b)!.id !== "grid") b = doStep(steps, b);
  b = must(steps, b, { type: "load" });
  const no = (a: StageAction) => {
    const r = act(steps, b, a);
    return isRefused(r) ? r.refused : null;
  };
  assert.equal(no({ type: "dip", id: "Zn" }), "not_that_one");
  assert.equal(no({ type: "beaker", id: "HCl" }), "not_that_one");
  b = must(steps, b, { type: "dip", id: "Mg" });
  assert.equal(no({ type: "dip", id: "Mg" }), "tried_that");
  assert.equal(no({ type: "beaker", id: "CuSO4" }), null);
  const free = apply(metalRules, [], start(), { type: "dip", id: "Cl" });
  assert.equal(isRefused(free) ? free.refused : null, "wrong_kind");
});

test("displays and free play say what happens", () => {
  assert.deepEqual(displaysOf(onStage("CuSO4", "Zn"), []).map((d) => d.value), ["Zn + CuSO₄", "copper coats the strip", "Cu"]);
  assert.equal(displaysOf(onStage("HCl", "Ag"), [])[2].value, "nothing");
  assert.match(dipFacts(onStage("AgNO3", "Ag"))[0], /same element/);
  for (const [e, s] of PAIRS) for (const f of dipFacts(onStage(s, e))) assert.doesNotMatch(f, /undefined|—/);
});

test("in the light, whole reactions happen: charges and atoms are all accounted for", () => {
  for (const [e, s] of PAIRS) {
    const r = react(e, s);
    const before = viewOf(onStage(s, e));
    const charge = (v: typeof before) => v.particles.filter((p) => p.charged).reduce((q, p) => q + chargeOf(p.id), 0);
    assert.equal(charge(before), 0, `${e} ${s} starts neutral`);
    const ions = before.particles.filter((p) => p.id === r.other && p.charged).length;
    const v = settled(before);
    assert.equal(charge(v), 0, `${e} ${s} ends neutral`);
    const freed = v.particles.filter((p) => p.id === r.other && !p.charged).length;
    assert.equal(freed, r.reacts ? ions : 0, `${e} ${s}: every ion that can be replaced is`);
    const given = v.trades.reduce((n, t) => n + t.givers.length * t.gives, 0);
    const taken = v.trades.reduce((n, t) => n + t.takers.length, 0) * (elementOf(e).kind === "halogen" ? 1 : Math.abs(chargeOf(r.other)));
    assert.equal(given, taken);
    for (const p of v.particles) {
      assert.ok(Math.hypot(p.x, p.z) < TANK.r + RADIUS && Math.abs(p.y) < 0.16, `${e} ${s} ${p.id} at ${p.x} ${p.y} ${p.z}`);
      if (p.id === e && p.charged && elementOf(e).kind !== "halogen") assert.ok(p.x > FACE, `${e} ${s}: a freed ion leaves the strip`);
    }
  }
});

test("steps are in part order, each asks for one thing, and names are used once", () => {
  const steps = makeSteps(5);
  assert.deepEqual([...new Set(steps.map((s) => s.part))], PARTS.map((p) => p.id));
  assert.equal(new Set(steps.map((s) => s.id)).size, steps.length);
  for (const s of steps) assert.equal([s.need, s.fields].filter(Boolean).length, 1, s.id);
  assert.equal(compound("Al", "SO4").formula, "Al₂(SO₄)₃");
});
