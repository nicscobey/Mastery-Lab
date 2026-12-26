import assert from "node:assert/strict";
import { test } from "node:test";
import { isRefused } from "../../core/model";
import { MOLECULES, MOLECULE_IDS, bondDirections, bondType, deltaEN, dipolesOf, directions, facingOf, isPolar, moleculeOf, partialCharges, shapeOf, shapeOfMolecule, strongestForce, type Vec } from "../chem";
import { apply, caughtUp, initialBench, partsToRepeat, results, stepOf, stumbles, tidy, type Action, type Bench } from "../model";
import { onStage } from "../stage";
import { PARTS, arrowsOff, domainsOff, forceReason, makeSteps, polarityReason, type Field, type LabStep } from "../steps";

const must = (steps: LabStep[], b: Bench, a: Action): Bench => {
  const r = apply(steps, b, a);
  if (isRefused(r)) throw new Error(`${a.type} refused: ${r.refused}`);
  return r.state;
};
const allRight = (s: LabStep) => Object.fromEntries(s.fields!.map((f) => [f.id, f.right]));

/** Does what the step asks, from whatever is in the viewer. */
function doStep(steps: LabStep[], b0: Bench, answer = allRight): Bench {
  const s = stepOf(steps, b0)!;
  let b = must(steps, b0, { type: "load" });
  if (s.fields) return must(steps, b, { type: "answer", given: answer(s) });
  const want = s.need?.to === "build" ? s.need.domains : s.check?.what === "domains" ? s.check.domains : null;
  if (want)
    for (const type of ["remove", "add"] as const)
      for (const what of ["atoms", "pairs"] as const) while (b.stage.kind === "shape" && (type === "add" ? b.stage.domains[what] < want[what] : b.stage.domains[what] > want[what])) b = must(steps, b, { type, what });
  if (s.check?.what === "arrows" && b.stage.kind === "molecule")
    dipolesOf(moleculeOf(b.stage.id)).forEach((d, bond) => {
      while (b.stage.kind === "molecule" && b.stage.arrows[bond] !== d) b = must(steps, b, { type: "arrow", bond });
    });
  if (s.check) return must(steps, b, { type: "check" });
  if (s.need?.to === "swap") return must(steps, b, { type: "swap", to: s.need.right });
  if (s.need?.to === "field") return must(steps, b, { type: "field", on: true });
  if (s.need?.to === "heat") return must(steps, b, { type: "heat" });
  while (s.need?.to === "face" && !b.done.includes(s.id)) b = must(steps, b, { type: "turn" });
  return b;
}
function play(seed: number, answer = allRight) {
  const steps = makeSteps(seed);
  let b = initialBench();
  for (let s = stepOf(steps, b); s; s = stepOf(steps, b)) {
    b = doStep(steps, b, answer);
    assert.ok(b.done.includes(s.id), `${s.id} is done`);
  }
  return { steps, b };
}
const upTo = (steps: LabStep[], id: string): Bench => {
  let b = initialBench();
  while (stepOf(steps, b)!.id !== id) b = doStep(steps, b);
  return must(steps, b, { type: "load" });
};

test("a perfect run finishes every step, with thirteen out of thirteen on the mysteries, for every seed", () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const { steps, b } = play(seed);
    assert.equal(b.done.length, steps.length);
    const r = results(steps, b);
    assert.equal(r.length, 13);
    assert.ok(r.every((x) => x.right));
    assert.equal(stumbles(steps, b).length, 0);
  }
});

test("shapes and angles are the notes' table", () => {
  const row = (atoms: number, pairs: number) => Object.values(shapeOf({ atoms, pairs })!).join(" ");
  assert.deepEqual(
    [row(2, 0), row(3, 0), row(2, 1), row(4, 0), row(3, 1), row(2, 2)],
    ["linear 180°", "trigonal planar 120°", "bent <120°", "tetrahedral 109.5°", "trigonal pyramidal ~107°", "bent ~104.5°"],
  );
});

test("the model's own angles match what the display says", () => {
  const angle = (a: Vec, b: Vec) => (Math.acos(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) * 180) / Math.PI;
  const angles = (atoms: number, pairs: number) => {
    const d = directions({ atoms, pairs }).atoms;
    return d.flatMap((a, i) => d.slice(i + 1).map((b) => Math.round(angle(a, b) * 10) / 10));
  };
  assert.deepEqual(angles(2, 0), [180]);
  assert.deepEqual(angles(3, 0), [120, 120, 120]);
  assert.deepEqual(angles(4, 0), [109.5, 109.5, 109.5, 109.5, 109.5, 109.5]);
  assert.deepEqual(angles(3, 1), [107, 107, 107]);
  assert.deepEqual(angles(2, 2), [104.5]);
  assert.ok(angles(2, 1)[0] < 120 && angles(2, 1)[0] > 115);
  for (let atoms = 0; atoms <= 4; atoms += 1)
    for (let pairs = 0; atoms + pairs <= 4; pairs += 1) {
      const d = directions({ atoms, pairs });
      assert.deepEqual([d.atoms.length, d.pairs.length], [atoms, pairs]);
      for (const v of [...d.atoms, ...d.pairs]) assert.ok(Math.abs(Math.hypot(...v) - 1) < 0.01, `${atoms},${pairs}`);
    }
});

test("bonds are classified as in the notes: Cl–Cl, H–Cl, C–H, K–Br, H–F", () => {
  const says = (a: Parameters<typeof deltaEN>[0], b: Parameters<typeof deltaEN>[0]) => `${deltaEN(a, b).toFixed(2)} ${bondType(a, b)}`;
  assert.deepEqual([says("Cl", "Cl"), says("H", "Cl"), says("C", "H"), says("K", "Br"), says("H", "F")], ["0.00 nonpolar covalent", "0.96 polar covalent", "0.35 nonpolar covalent", "2.14 ionic", "1.78 polar covalent"]);
});

test("molecules: polar or not, and the strongest force", () => {
  const polar = MOLECULE_IDS.filter((id) => isPolar(moleculeOf(id)));
  assert.deepEqual(polar.sort(), ["ch2o", "ch3cl", "ch3f", "h2o", "hbr", "hf", "nf3", "nh3", "pf3", "scl2", "so2"]);
  assert.deepEqual(MOLECULE_IDS.filter((id) => strongestForce(moleculeOf(id)) === "hydrogen bonding").sort(), ["h2o", "hf", "nh3"]);
  assert.equal(shapeOfMolecule(MOLECULES.hbr).shape, "linear");
  assert.deepEqual(partialCharges(MOLECULES.h2o), { center: -1, outer: [1, 1] });
  assert.deepEqual(partialCharges(MOLECULES.ch3cl), { center: 1, outer: [-1, 0, 0, 0] });
  assert.equal(bondDirections(MOLECULES.hbr).atoms.length, 1);
});

test("Lewis structures have the right number of valence electrons", () => {
  const valence: Record<string, number> = { H: 1, B: 3, C: 4, N: 5, O: 6, F: 7, Si: 4, P: 5, S: 6, Cl: 7, Br: 7 };
  for (const id of MOLECULE_IDS) {
    const m = moleculeOf(id);
    const drawn = 2 * m.pairs + m.bonds.reduce((n, b) => n + 2 * b.order + 2 * b.lone, 0);
    assert.equal(drawn, valence[m.center] + m.bonds.reduce((n, b) => n + valence[b.to], 0), id);
  }
});

test("a pair has to face opposite ends before it can be warmed", () => {
  const steps = makeSteps(1);
  assert.deepEqual([0, 1, 2, 3].map((t) => facingOf(MOLECULES.h2o, t)), ["alike", "sideways", "opposite", "sideways"]);
  assert.equal(facingOf(MOLECULES.ch4, 0), "none");
  const b = { ...initialBench(), stage: onStage.pair("h2o") };
  const r = apply([], b, { type: "heat" });
  assert.ok(isRefused(r) && r.refused === "face_first");
  const at = upTo(steps, "ch3cl-face");
  const early = apply(steps, at, { type: "field", on: true });
  assert.ok(isRefused(early));
});

test("the field and the arrows wait for their own step", () => {
  const steps = makeSteps(1);
  const b = upTo(steps, "co2-arrows");
  const r = apply(steps, b, { type: "field", on: true });
  assert.ok(isRefused(r) && r.refused === "not_yet");
  const card = upTo(steps, "ch3cl-card");
  const c = apply(steps, card, { type: "arrow", bond: 0 });
  assert.ok(isRefused(c) && c.refused === "card_first");
});

test("wrong arrows say which bond, and why", () => {
  assert.match(arrowsOff(MOLECULES.h2o, [1, 1])!, /backwards.*toward O/);
  assert.match(arrowsOff(MOLECULES.h2o, [-1, 0])!, /Every O–H bond.*1\.24/);
  assert.match(arrowsOff(MOLECULES.ch3cl, [1, 1, 0, 0])!, /C–H.*0\.35.*no arrow/);
  assert.equal(arrowsOff(MOLECULES.ch3cl, [1, 0, 0, 0]), null);
  const steps = makeSteps(1);
  let b = must(steps, upTo(steps, "hbr-arrow"), { type: "check" });
  assert.match(b.checks["hbr-arrow"].help!, /needs an arrow/);
  b = must(steps, b, { type: "arrow", bond: 0 });
  assert.equal(b.checks["hbr-arrow"].help, null);
});

test("a wrong build says what to change", () => {
  assert.match(domainsOff({ atoms: 2, pairs: 1 }, { atoms: 2, pairs: 2 })!, /needs 3, and you have 4/);
  assert.match(domainsOff({ atoms: 2, pairs: 1 }, { atoms: 3, pairs: 0 })!, /one of the domains is a lone pair/);
  assert.match(domainsOff({ atoms: 3, pairs: 1 }, { atoms: 3, pairs: 0 }, "nh3")!, /lone pairs on nitrogen/);
  assert.equal(domainsOff({ atoms: 3, pairs: 1 }, { atoms: 3, pairs: 1 }, "nh3"), null);
});

test("every wrong choice and a spread of wrong numbers get help", () => {
  for (let seed = 1; seed <= 40; seed += 1)
    for (const s of makeSteps(seed))
      for (const f of s.fields ?? []) {
        if (f.kind === "choice") assert.ok(f.choices.includes(f.right), `${s.id}.${f.id}`);
        const tries = f.kind === "choice" ? f.choices : f.kind === "number" ? ["1", "2", "3", "4", "6"] : ["0", "1.5", "5.38", "6.18"];
        for (const t of tries.filter((x) => x !== f.right)) {
          const help = f.help(t);
          assert.ok(help.length > 20, `${s.id}.${f.id} ${t}`);
          assert.doesNotMatch(help, /undefined|NaN|—/);
          if (f.kind !== "choice") assert.match(help, new RegExp(`\\b${f.right.replace(".", "\\.")}\\b`));
        }
      }
  for (const id of MOLECULE_IDS) assert.doesNotMatch(polarityReason(moleculeOf(id)) + forceReason(moleculeOf(id)), /undefined/);
});

test("the mysteries leave the problem set's and the test review's molecules alone", () => {
  const taken = /CHCl₃|OF₂|CCl₄|PCl₃|CS₂|O₃\b|HCN|CH₂Cl₂|CH₃OH|H₂S|CHF₃|CH₃Br|CH₂Br₂/;
  for (let seed = 1; seed <= 60; seed += 1)
    for (const s of makeSteps(seed).filter((x) => x.final)) assert.doesNotMatch(`${s.ask} ${s.fields!.flatMap((f) => (f.kind === "choice" ? f.choices : [])).join(" ")}`, taken);
});

test("practice can be tried again; a mystery gets one check, then moves on", () => {
  const { steps, b } = play(3, (s) => (s.id === "mystery-shape" ? { domains: "9", shape: "linear" } : allRight(s)));
  assert.equal(results(steps, b).filter((r) => r.right).length, 11);
  const at = upTo(steps, "co2-shape");
  const wrong = must(steps, at, { type: "answer", given: { domains: "4", shape: "bent" } });
  assert.equal(stepOf(steps, wrong)!.id, "co2-shape");
  assert.match(wrong.answers["co2-shape"].domains.help!, /double bond as two/);
  const fixed = must(steps, wrong, { type: "answer", given: { domains: "2", shape: "linear" } });
  assert.deepEqual(stumbles(steps, fixed).map((s) => s.id), ["co2-shape"]);
});

test("typed numbers are read kindly", () => {
  const f: Field = { id: "x", label: "", kind: "decimal", right: "0.96", help: () => "" };
  assert.deepEqual([tidy(f, ".96"), tidy(f, "0,96"), tidy(f, "x"), tidy(f, "")], [".96", "0.96", null, null]);
});

test("every part has steps, in order, and step names are used once", () => {
  const steps = makeSteps(5);
  assert.deepEqual([...new Set(steps.map((s) => s.part))], PARTS.map((p) => p.id));
  assert.equal(new Set(steps.map((s) => s.id)).size, steps.length);
  for (const s of steps) assert.equal([s.need, s.check, s.fields].filter(Boolean).length, 1, s.id);
});

test("a student who misses gets one more like it; one who doesn't never sees it", () => {
  const extras = makeSteps(5).filter((s) => s.again).map((s) => s.id);
  assert.deepEqual(extras, ["ch2o-again", "mgcl-again", "cf4-again", "hbr-again"]);
  const steps = makeSteps(5);
  const seen: string[] = [];
  let b = initialBench();
  for (let s = stepOf(steps, b); s; s = stepOf(steps, b)) {
    if (s.again) seen.push(s.id);
    if (s.id === "ch-type") b = must(steps, must(steps, b, { type: "load" }), { type: "answer", given: { delta: "4.75", type: "ionic" } });
    if (s.id === "nh3-force") b = must(steps, must(steps, b, { type: "load" }), { type: "how" });
    b = doStep(steps, b);
  }
  assert.deepEqual(seen, ["mgcl-again", "hbr-again"]);
  assert.deepEqual(partsToRepeat(steps, b), ["bonds", "forces"]);
});

test("Show me how explains every box without calling it wrong, and only in practice", () => {
  const steps = makeSteps(1);
  let b = initialBench();
  for (let s = stepOf(steps, b); s; s = stepOf(steps, b)) {
    if (s.fields) {
      const at = must(steps, b, { type: "load" });
      const r = apply(steps, at, { type: "how" });
      if (s.final) assert.ok(isRefused(r));
      else {
        assert.ok(!isRefused(r));
        for (const f of s.fields) {
          const a = r.state.answers[s.id][f.id];
          assert.ok(a.shown && !a.right && a.help!.length > 20, `${s.id}.${f.id}`);
          assert.doesNotMatch(a.help!, /^(You|Being|Having)|undefined|NaN/, `${s.id}.${f.id}`);
        }
      }
    }
    b = doStep(steps, b);
  }
});

test("a run kept before the lab gained steps goes on from where it was", () => {
  const { steps, b } = play(2);
  const old = { ...b, done: b.done.filter((id) => !id.endsWith("-again") && id !== "chain-card") };
  assert.equal(stepOf(steps, caughtUp(steps, old)), undefined);
  assert.equal(stepOf(steps, caughtUp(steps, initialBench()))!.id, "two");
});
