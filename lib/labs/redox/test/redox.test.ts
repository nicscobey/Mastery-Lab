import assert from "node:assert/strict";
import { test } from "node:test";
import { isRefused } from "../../core/model";
import { apply, initialBench, partsToRepeat, results, stepOf, type Bench, type CardAction } from "../../guided/engine";
import { FREE_HALOGENS, FREE_METALS, SOLUTION_IDS, forHalogens, pairKey, react } from "../../metals/chem";
import { metalRules, onStage, type Stage, type StageAction } from "../../metals/stage";
import { OXYANIONS, centerState, halfOf, halfText, ionicText, redoxOf, type OxyanionId, type Pair } from "../chem";
import { MYSTERY_PAIRS, PARTS, displaysOf, makeSteps, redoxFacts, type LabStep } from "../steps";

const REACTS = SOLUTION_IDS.flatMap((s) => (forHalogens(s) ? FREE_HALOGENS : FREE_METALS).filter((e) => react(e, s).reacts && react(e, s).other !== e).map((e) => [e, s] as Pair));
const act = (steps: LabStep[], b: Bench<Stage>, a: StageAction | CardAction): Bench<Stage> => {
  const r = apply(metalRules, steps, b, a);
  if (isRefused(r)) throw new Error(`${stepOf(steps, b)?.id}: ${a.type} refused: ${r.refused}`);
  return r.state;
};
const allRight = (s: LabStep) => Object.fromEntries(s.fields!.map((f) => [f.id, f.right]));
function play(seed: number, answer = allRight) {
  const steps = makeSteps(seed);
  let b = initialBench<Stage>(metalRules.start);
  for (let s = stepOf(steps, b); s; s = stepOf(steps, b)) {
    b = act(steps, b, { type: "load" });
    if (s.fields) b = act(steps, b, { type: "answer", given: answer(s) });
    else if (s.need?.to === "dip") b = act(steps, b, { type: "dip", id: s.need.element });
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

test("half-reactions put the electrons where they belong", () => {
  assert.equal(halfText(halfOf("Zn", "oxidation")), "Zn → Zn²⁺ + 2e⁻");
  assert.equal(halfText(halfOf("Cu", "reduction")), "Cu²⁺ + 2e⁻ → Cu");
  assert.equal(halfText(halfOf("Ag", "reduction")), "Ag⁺ + e⁻ → Ag");
  assert.equal(halfText(halfOf("H", "reduction")), "2 H⁺ + 2e⁻ → H₂");
  assert.equal(halfText(halfOf("Br", "oxidation")), "2 Br⁻ → Br₂ + 2e⁻");
  assert.equal(halfText(halfOf("Cl", "reduction")), "Cl₂ + 2e⁻ → 2 Cl⁻");
});

test("every ionic equation balances: atoms, charge and electrons, and it agrees with the full equation", () => {
  assert.equal(ionicText(redoxOf(["Al", "NiNO32"])), "2 Al + 3 Ni²⁺ → 2 Al³⁺ + 3 Ni");
  assert.equal(ionicText(redoxOf(["Mg", "AgNO3"])), "Mg + 2 Ag⁺ → Mg²⁺ + 2 Ag");
  assert.equal(ionicText(redoxOf(["Al", "HCl"])), "2 Al + 6 H⁺ → 2 Al³⁺ + 3 H₂");
  assert.equal(ionicText(redoxOf(["Cl", "KBr"])), "2 Br⁻ + Cl₂ → Br₂ + 2 Cl⁻");
  for (const pair of REACTS) {
    const x = redoxOf(pair);
    for (const h of [x.ox, x.red]) assert.equal(h.n[0] * h.charges[0] - h.n[1] * h.charges[1], h.kind === "oxidation" ? -h.electrons : h.electrons, `${pair}: ${halfText(h)}`);
    assert.equal(x.by[0] * x.ox.electrons, x.by[1] * x.red.electrons);
    assert.equal(x.n[0] * x.ox.charges[0] + x.n[1] * x.red.charges[0], x.n[2] * x.ox.charges[1] + x.n[3] * x.red.charges[1], `${pair}: charge`);
    // The full equation may need doubling to keep whole formulas; the metals' share is the same.
    assert.equal(x.r.electrons % x.electrons, 0, `${pair}`);
    if (x.r.element === x.ox.id) assert.equal(x.r.n[0] / x.r.n[3], x.n[0] / x.n[3], `${pair}`);
  }
});

test("oxidation states of the middle atoms are the textbook ones", () => {
  const want: Record<OxyanionId, number> = { NO3: 5, SO4: 6, CO3: 4, SO3: 4, ClO4: 7, BrO3: 5 };
  for (const id of Object.keys(OXYANIONS) as OxyanionId[]) assert.equal(centerState(OXYANIONS[id]), want[id], id);
});

test("scored questions react, and leave the notes' and the lab's own examples alone", () => {
  const own = new Set(makeSteps(1).filter((s) => !s.final).flatMap((s) => [s.need?.to === "dip" ? pairKey(s.need.element, s.need.solution) : "", ...[s.load, s.prove].map((st) => (st?.element ? pairKey(st.element, st.solution) : ""))]));
  for (const id of ["Mg+HCl", "Cu+AgNO3", "Al+AgNO3"]) own.add(id);
  for (const [e, s] of Object.values(MYSTERY_PAIRS).flat()) {
    assert.ok(react(e, s).reacts, `${e} ${s}`);
    assert.ok(!own.has(pairKey(e, s)), `${e} ${s}`);
  }
});

test("every wrong choice gets help that gives the right answer, and nothing reads as broken", () => {
  const broken = /undefined|\bNaN\b|—|\.\.|\bnull\b|[+] [+−]\d|--/;
  for (let seed = 1; seed <= 80; seed += 1)
    for (const s of makeSteps(seed)) {
      for (const t of [s.task, s.ask ?? "", s.line.text, ...s.say.map((l) => l.text), ...(s.then ?? []).map((l) => l.text)]) assert.doesNotMatch(t, broken, s.id);
      for (const f of s.fields ?? []) {
        if (f.kind === "choice") {
          assert.ok(f.choices.includes(f.right), `${s.id}.${f.id}: ${f.right}`);
          assert.equal(new Set(f.choices).size, f.choices.length, `${s.id}.${f.id}: ${f.choices.join(" / ")}`);
        }
        for (const t of ["", ...("choices" in f ? f.choices : ["1", "4"]).filter((x) => x !== f.right)]) {
          assert.ok(f.help(t).length > 20, `${s.id}.${f.id}`);
          assert.doesNotMatch(f.help(t), broken, `${s.id}.${f.id}: ${f.help(t)}`);
          if (f.kind === "number") assert.match(f.help(t), new RegExp(`\\b${f.right}`), `${s.id}.${f.id}: ${f.help(t)}`);
        }
      }
    }
});

test("the right choice moves around, and redox or not goes both ways", () => {
  const at = new Set<number>();
  for (let seed = 1; seed <= 40; seed += 1) for (const f of makeSteps(seed).filter((s) => s.final && s.id !== "mystery-halogen").flatMap((s) => s.fields!)) if (f.kind === "choice" && f.choices.length === 3) at.add(f.choices.indexOf(f.right));
  assert.deepEqual([...at].sort(), [0, 1, 2]);
  const sorts = Array.from({ length: 40 }, (_, seed) => makeSteps(seed).find((s) => s.id === "mystery-sort")!.fields![0].right);
  assert.equal(new Set(sorts).size, 2);
});

test("a display never gives away what the card is asking", () => {
  for (const s of makeSteps(3)) {
    if (!s.fields || s.final) continue;
    const asks = s.fields.some((f) => ["oxidized", "reduced", "agent", "zn", "cu", "ni", "ag", "fe"].includes(f.id));
    if (asks) assert.deepEqual(s.off, ["ox", "red"], s.id);
  }
  for (const s of makeSteps(3).filter((x) => x.final)) assert.ok(!s.load?.element, `${s.id}: the bench only shows it after the answer`);
  assert.deepEqual(displaysOf(onStage("CuSO4", "Zn"), []).map((d) => d.value), ["Zn + CuSO₄", "Zn", "Cu²⁺"]);
  assert.deepEqual(displaysOf(onStage("CuSO4", "Zn"), ["ox", "red"]).map((d) => d.value), ["Zn + CuSO₄", null, null]);
  assert.deepEqual(displaysOf(onStage("KBr", "Cl"), []).map((d) => d.value), ["Cl₂ + KBr", "Br⁻", "Cl₂"]);
});

test("free play explains every mix", () => {
  for (const s of SOLUTION_IDS) for (const e of forHalogens(s) ? FREE_HALOGENS : FREE_METALS) for (const f of redoxFacts(onStage(s, e))) assert.doesNotMatch(f, /undefined|—/);
  assert.match(redoxFacts(onStage("CuSO4", "Zn"))[0], /Zn went from 0 to \+2: it's oxidized/);
});

test("steps are in part order, each asks for one thing, and names are used once", () => {
  const steps = makeSteps(5);
  assert.deepEqual([...new Set(steps.map((s) => s.part))], PARTS.map((p) => p.id));
  assert.equal(new Set(steps.map((s) => s.id)).size, steps.length);
  for (const s of steps) assert.equal([s.need, s.fields].filter(Boolean).length, 1, s.id);
});
