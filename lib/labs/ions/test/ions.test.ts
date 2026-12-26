import assert from "node:assert/strict";
import { test } from "node:test";
import { isRefused } from "../../core/model";
import { apply, caughtUp, initialBench, partsToRepeat, results, stepOf, stumbles, tidy, toggled, type Bench, type CardAction } from "../../guided/engine";
import { SIX, SOLUTIONS, FREE_BOTTLES, SOLUTION_IDS, completeText, compound, ionOf, ionsOf, isSoluble, mix, molecularText, net, netText, pairKey, spectators, type SolutionId } from "../chem";
import { bottlesFor, displaysOf, ionRules, onStage, type Stage, type StageAction } from "../stage";
import { PARTS, makeSteps, mixFacts, type LabStep } from "../steps";

const start = () => initialBench<Stage>(ionRules.start);
const act = (steps: LabStep[], b: Bench<Stage>, a: StageAction | CardAction) => apply(ionRules, steps, b, a);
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
  if (n.to === "dissolve") return must(steps, b, { type: "dissolve" });
  if (n.to === "mix") for (const id of n.pair) b = must(steps, b, { type: "drop", id });
  if (n.to === "mix-each") for (const o of n.others.filter((x) => !b0.tried.includes(pairKey(x, n.one)))) for (const id of [o, n.one]) b = must(steps, b, { type: "drop", id });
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
const upTo = (steps: LabStep[], id: string) => {
  let b = start();
  while (stepOf(steps, b)!.id !== id) b = doStep(steps, b);
  return must(steps, b, { type: "load" });
};
const says = (steps: LabStep[]) => steps.flatMap((s) => [s.task, s.ask ?? "", s.line.text, ...s.say.map((l) => l.text), ...(s.then ?? []).map((l) => l.text), ...(s.fields ?? []).flatMap((f) => [f.label, f.how ?? "", ...("choices" in f ? f.choices : [])])]);

test("a perfect run finishes every step with full marks, for every seed", () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const { steps, b } = play(seed);
    assert.equal(b.done.length, steps.length);
    const r = results(steps, b);
    assert.equal(r.length, 11);
    assert.ok(r.every((x) => x.right));
    assert.equal(stumbles(steps, b).length, 0);
    assert.deepEqual(partsToRepeat(steps, b), []);
  }
});

test("formulas are neutral, with parentheses only where they belong", () => {
  const f = (c: Parameters<typeof compound>[0], a: Parameters<typeof compound>[1]) => compound(c, a).formula;
  assert.deepEqual([f("Ca", "Cl"), f("Mg", "OH"), f("Mg", "SO4"), f("NH4", "CO3"), f("Fe", "OH"), f("Al", "SO4"), f("Ca", "PO4"), f("Na", "OH")], ["CaCl₂", "Mg(OH)₂", "MgSO₄", "(NH₄)₂CO₃", "Fe(OH)₃", "Al₂(SO₄)₃", "Ca₃(PO₄)₂", "NaOH"]);
});

test("the notes' own examples come out as the notes have them", () => {
  const m = mix("NaCl", "AgNO3");
  assert.equal(molecularText(m), "NaCl(aq) + AgNO₃(aq) → NaNO₃(aq) + AgCl(s)");
  assert.equal(completeText(m), "Na⁺(aq) + Cl⁻(aq) + Ag⁺(aq) + NO₃⁻(aq) → Na⁺(aq) + NO₃⁻(aq) + AgCl(s)");
  assert.equal(netText(m), "Ag⁺(aq) + Cl⁻(aq) → AgCl(s)");
  assert.deepEqual(spectators(m), ["Na", "NO3"]);
  assert.equal(molecularText(mix("FeCl3", "NaOH")), "FeCl₃(aq) + 3 NaOH(aq) → Fe(OH)₃(s) + 3 NaCl(aq)");
  assert.equal(netText(mix("MgCl2", "K3PO4")), "3 Mg²⁺(aq) + 2 PO₄³⁻(aq) → Mg₃(PO₄)₂(s)");
});

test("every pair of bottles balances, in atoms and in charge", () => {
  for (const a of FREE_BOTTLES)
    for (const b of FREE_BOTTLES) {
      const m = mix(a, b);
      if (a === b || m.a.cation === m.b.cation || m.a.anion === m.b.anion) {
        assert.equal(m.solid, null, `${a} ${b}`);
        continue;
      }
      const count = (cs: { c: (typeof m)["a"]; n: number }[]) => {
        const by: Record<string, number> = {};
        for (const { c, n } of cs) for (const i of ionsOf(c, n)) by[i.id] = (by[i.id] ?? 0) + i.n;
        return Object.entries(by).sort();
      };
      assert.deepEqual(count([{ c: m.a, n: m.n[0] }, { c: m.b, n: m.n[1] }]), count([{ c: m.products[0], n: m.n[2] }, { c: m.products[1], n: m.n[3] }]), `${a} ${b}`);
      const g = m.n.reduce((x, y) => { while (y) [x, y] = [y, x % y]; return x; });
      assert.equal(g, 1, `${a} ${b} is in lowest terms`);
      // Two solids at once would need another kind of equation: the lab never offers them.
      assert.ok(m.products.some(isSoluble), `${a} ${b}`);
      const n = net(m);
      if (n) assert.equal(n.cation.n * ionOf(n.cation.id).charge + n.anion.n * ionOf(n.anion.id).charge, 0);
    }
});

test("the class lab's fifteen pairs follow the class's chart", () => {
  const solid: string[] = [];
  SIX.forEach((a, i) => SIX.slice(i + 1).forEach((b) => mix(a, b).solid && solid.push(`${a}+${b}: ${mix(a, b).solid!.formula}`)));
  assert.deepEqual(solid, ["CaCl2+Na2CO3: CaCO₃", "CaCl2+NaOH: Ca(OH)₂", "Na2CO3+MgSO4: MgCO₃", "Na2CO3+FeCl3: Fe₂(CO₃)₃", "MgSO4+NaOH: Mg(OH)₂", "NaOH+FeCl3: Fe(OH)₃"]);
  assert.match(mixFacts(mix("Na2CO3", "FeCl3")).join(" "), /mostly Fe\(OH\)₃/);
  assert.match(mixFacts(mix("CaCl2", "MgSO4")).join(" "), /slightly soluble/);
  assert.match(mixFacts(mix("NaOH", "Na2CO3")).join(" "), /Both solutions have Na⁺/);
});

test("the mysteries leave the notes', the problem set's and the class lab's reactions alone", () => {
  const taken = new Set([["CaCl2", "AgNO3"], ["BaCl2", "Na2SO4"], ["CuCl2", "K3PO4"], ["CuCl2", "NaOH"], ["K2CO3", "CaCl2"], ["BaNO32", "K2SO4"], ["PbNO32", "KI"], ["NaCl", "AgNO3"], ["CaCl2", "Na2CO3"], ["BaCl2", "Na2CO3"], ["Na3PO4", "CaCl2"]].map(([a, b]) => pairKey(a as SolutionId, b as SolutionId)));
  for (let seed = 1; seed <= 60; seed += 1)
    for (const s of makeSteps(seed).filter((x) => x.final))
      for (const st of [s.prove, s.load]) if (st?.kind === "well" && st.drops.length === 2) assert.ok(!taken.has(pairKey(st.drops[0], st.drops[1])) && !st.drops.every((d) => SIX.includes(d)), s.id);
});

test("every wrong choice gets help that gives the right answer, and nothing reads as broken", () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const steps = makeSteps(seed);
    for (const s of steps)
      for (const f of s.fields ?? []) {
        const tries = f.kind === "choice" ? f.choices : f.kind === "many" ? [f.choices[0], f.choices[1], f.choices.join("|"), f.choices.slice(0, 2).join("|"), f.choices.slice(2).join("|")] : ["1", "2", "3", "4", "6", "9"];
        if (f.kind === "choice") {
          assert.ok(f.choices.includes(f.right), `${s.id}.${f.id}`);
          assert.equal(new Set(f.choices).size, f.choices.length, `${s.id}.${f.id}`);
        }
        for (const t of ["", ...tries.filter((x) => x !== f.right)]) {
          const help = f.help(t);
          assert.ok(help.length > 20, `${s.id}.${f.id} ${t}`);
          assert.doesNotMatch(help, /undefined|\bNaN\b|—|\.\./, `${s.id}.${f.id} ${t}`);
          if (f.kind === "number") assert.match(help, new RegExp(f.right === "1" ? "\\b1\\b|one" : `\\b${f.right}\\b`), `${s.id}.${f.id}: ${help}`);
        }
      }
    for (const t of says(steps)) assert.doesNotMatch(t, /undefined|\bNaN\b|—/);
  }
});

test("the right choice isn't always in the same place", () => {
  const at = new Set<number>();
  for (let seed = 1; seed <= 30; seed += 1) for (const f of makeSteps(seed).filter((s) => s.final).flatMap((s) => s.fields!)) if (f.kind === "choice" && (f.id === "net" || f.id === "products")) at.add(f.choices.indexOf(f.right));
  assert.deepEqual([...at].sort(), [0, 1, 2]);
});

test("the bench says no, and why", () => {
  const steps = makeSteps(1);
  const no = (b: Bench<Stage>, a: StageAction) => {
    const r = act(steps, b, a);
    return isRefused(r) ? r.refused : null;
  };
  assert.equal(no(upTo(steps, "salt"), { type: "drop", id: "NaCl" }), "no_well");
  let b = upTo(steps, "first-mix");
  assert.equal(no(b, { type: "drop", id: "KNO3" }), "not_that_one");
  b = must(steps, b, { type: "drop", id: "AgNO3" });
  assert.equal(no(b, { type: "drop", id: "AgNO3" }), "same");
  assert.equal(no(upTo(steps, "mix-card"), { type: "drop", id: "NaCl" }), "card_first");
  let p = must(steps, upTo(steps, "plate"), { type: "drop", id: "CaCl2" });
  assert.equal(no(p, { type: "drop", id: "KNO3" }), "needs_the_one");
  p = must(steps, p, { type: "drop", id: "NaOH" });
  p = must(steps, p, { type: "drop", id: "NaOH" });
  assert.equal(no(p, { type: "drop", id: "CaCl2" }), "tried_that");
  for (const s of steps) if (s.need) assert.ok(s.need.to === "dissolve" || bottlesFor(s.need).length >= 2);
});

test("a display that's the question is off", () => {
  assert.deepEqual(displaysOf(onStage.well("NaCl", "AgNO3"), ["solid"]).map((d) => d.value), ["NaCl + AgNO₃", "it turned cloudy", null]);
  assert.equal(displaysOf(onStage.well("NaCl", "KNO3"), [])[2].value, "none");
  for (const id of SOLUTION_IDS) assert.ok(SOLUTIONS[id].formula.length > 2);
});

test("tapping ions keeps the card's order; numbers are read kindly", () => {
  const c = ["a", "b", "c"];
  assert.equal(toggled(c, toggled(c, "", "c"), "a"), "a|c");
  assert.equal(toggled(c, "a|c", "a"), "c");
  const f = { id: "x", label: "", kind: "number", right: "3", help: () => "" } as const;
  assert.deepEqual([tidy(f, " 03 "), tidy(f, "x"), tidy(f, "")], ["3", null, null]);
});

test("a miss brings one more like it, and names the part to practice", () => {
  const steps = makeSteps(4);
  const seen: string[] = [];
  let b = start();
  for (let s = stepOf(steps, b); s; s = stepOf(steps, b)) {
    if (s.again) seen.push(s.id);
    if (s.id === "rules-card") b = must(steps, must(steps, b, { type: "load" }), { type: "answer", given: { p: "soluble (aq)", q: "soluble (aq)", solid: "No Rxn" } });
    if (s.id === "fe-net") b = must(steps, must(steps, b, { type: "load" }), { type: "how" });
    b = doStep(steps, b);
  }
  assert.deepEqual(seen, ["predict-again", "equation-again"]);
  assert.deepEqual(partsToRepeat(steps, b), ["predict", "equations"]);
});

test("a mystery gets one check, then moves on, and shows its answer on the bench", () => {
  const { steps, b } = play(3, (s) => (s.id === "mystery-numbers" ? { cation: "1", anion: "1", charge: "0" } : allRight(s)));
  assert.equal(results(steps, b).filter((r) => r.right).length, 9);
  assert.ok(b.stage.kind === "well" && b.stage.lit);
  assert.deepEqual(partsToRepeat(steps, b), ["equations"]);
});

test("steps are in part order, each asks for one thing, and names are used once", () => {
  const steps = makeSteps(5);
  assert.deepEqual([...new Set(steps.map((s) => s.part))], PARTS.map((p) => p.id));
  assert.equal(new Set(steps.map((s) => s.id)).size, steps.length);
  for (const s of steps) assert.equal([s.need, s.fields].filter(Boolean).length, 1, s.id);
  const { b } = play(5);
  assert.equal(stepOf(steps, caughtUp(steps, { ...b, done: b.done.filter((id) => id !== "mix-card") })), undefined);
});
