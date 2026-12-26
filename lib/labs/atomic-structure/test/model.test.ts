import assert from "node:assert/strict";
import { test } from "node:test";
import { isRefused } from "../../core/model";
import { ELEMENTS, MOST, TABLE_MASS, chargeMark, chargeOf, isotopeText, massNumber, placeOf, same, shells, signed, valence, type Counts, type Particle } from "../atoms";
import { BORON, CHLORINE, COPPER, GALLIUM, LITHIUM, SILVER, atomicMass, relativeMass } from "../mass";
import { apply, initialBench, refusalText, results, secondTries, stepOf, stumbles, tidy, type Action, type Bench } from "../model";
import { PARTS, lookBack, makeSteps, whatsOff, type Field, type LabStep } from "../steps";

const must = (steps: LabStep[], b: Bench, a: Action): Bench => {
  const r = apply(steps, b, a);
  if (isRefused(r)) throw new Error(`${a.type} refused: ${r.refused}`);
  return r.state;
};
/** One particle at a time from what's in the builder to `to`. */
function buildTo(steps: LabStep[], b0: Bench, to: Counts): Bench {
  let b = b0;
  for (const what of ["p", "n", "e"] as Particle[])
    while (b.counts[what] !== to[what]) b = must(steps, b, { type: b.counts[what] < to[what] ? "add" : "remove", what });
  return b;
}
const allRight = (s: LabStep) => Object.fromEntries(s.fields!.map((f) => [f.id, f.right]));

/** Plays every step, answering with `answer`. */
function play(seed: number, answer: (s: LabStep) => Record<string, string> = allRight) {
  const steps = makeSteps(seed);
  let b = initialBench();
  const atoms: Record<string, Counts> = {};
  for (let guard = 0; guard < 100; guard += 1) {
    const s = stepOf(steps, b);
    if (!s) break;
    b = must(steps, b, { type: "load" });
    if (s.goal) b = buildTo(steps, b, s.goal);
    else if (s.build) b = must(steps, buildTo(steps, b, s.build), { type: "check_atom" });
    else b = must(steps, b, { type: "answer", given: answer(s) });
    assert.ok(b.done.includes(s.id), `${s.id} is done`);
    atoms[s.id] = b.counts;
  }
  return { steps, b, atoms };
}

test("a perfect run finishes every step, with twelve out of twelve on the mysteries, for every seed", () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const { steps, b } = play(seed);
    assert.equal(b.done.length, steps.length);
    const r = results(steps, b);
    assert.equal(r.length, 12);
    assert.ok(r.every((x) => x.right));
    assert.equal(stumbles(steps, b).length, 0);
  }
});

test("the notes' own numbers: Cl⁻ in the lab, K⁺ and Ca²⁺ isoelectronic with argon", () => {
  assert.deepEqual([chargeOf({ p: 17, n: 20, e: 18 }), massNumber({ p: 17, n: 20, e: 18 })], [-1, 37]);
  const { atoms } = play(1);
  assert.equal(isotopeText(atoms.potassium), "³⁹K⁺");
  assert.equal(isotopeText(atoms.calcium), "⁴⁰Ca²⁺");
  assert.equal(atoms.potassium.e, atoms.calcium.e);
});

test("shells fill 2-8-8, and valence electrons are the outermost shell's", () => {
  assert.deepEqual([1, 2, 3, 4, 10, 11, 18, 20].map(shells), [[1], [2], [2, 1], [2, 2], [2, 8], [2, 8, 1], [2, 8, 8], [2, 8, 8, 2]]);
  // As in the notes: H 1, He 2, Li 1, Be 2.
  assert.deepEqual([1, 2, 3, 4, 0].map(valence), [1, 2, 1, 2, 0]);
});

test("charges are written as chemists write them", () => {
  assert.deepEqual([2, 1, 0, -1, -3].map(chargeMark), ["2+", "+", "", "−", "3−"]);
  assert.deepEqual([2, 0, -1].map(signed), ["+2", "0", "−1"]);
  assert.equal(ELEMENTS.length, MOST.p + 1);
});

test("a typed charge can be written either way round, but needs its sign", () => {
  const f: Field = { id: "q", label: "", kind: "charge", right: "+2", help: () => "" };
  for (const t of ["+2", "2+", " 2+ ", "²⁺".replace("²", "2")]) assert.equal(tidy(f, t), "+2", t);
  for (const t of ["-1", "−", "1-", "–1", "⁻"]) assert.equal(tidy(f, t), "−1", t);
  assert.equal(tidy(f, "2"), "no_sign");
  assert.equal(tidy(f, "0"), "0");
  for (const t of ["", "two", "+-2", "+123"]) assert.equal(tidy(f, t), null, t);
  const symbol: Field = { ...f, kind: "symbol" };
  assert.equal(tidy(symbol, "mG"), "Mg");
});

test("a wrong build says which mistake it was, and following the help fixes it", () => {
  const n15 = { p: 7, n: 8, e: 7 };
  assert.match(whatsOff(n15, { p: 15, n: 0, e: 0 })!, /15 is the mass number/);
  assert.match(whatsOff(n15, { p: 7, n: 15, e: 7 })!, /15 − 7 = 8/);
  assert.match(whatsOff(n15, { p: 7, n: 8, e: 8 })!, /neutral/);
  const s34 = { p: 16, n: 18, e: 18 };
  assert.match(whatsOff(s34, { p: 16, n: 18, e: 16 })!, /neutral.*2 more: 16 \+ 2 = 18/);
  assert.match(whatsOff(s34, { p: 16, n: 18, e: 14 })!, /wrong way/);
  assert.equal(whatsOff(s34, s34), null);
});

test("every wrong choice and a spread of wrong numbers get help that states the right answer", () => {
  for (let seed = 1; seed <= 30; seed += 1)
    for (const s of makeSteps(seed))
      for (const f of s.fields ?? []) {
        const tries = f.kind === "choice" ? f.choices : f.kind === "charge" ? ["+1", "−2", "0", "+3"] : f.kind === "symbol" ? ["H", "Xe"] : f.kind === "decimal" ? ["199.2", "10.51", "6.52", "3"] : ["1", "4", "13", "27", "40"];
        if (f.kind === "choice") assert.ok(f.choices.includes(f.right), `${s.id}.${f.id}`);
        for (const t of tries.filter((x) => x !== f.right)) {
          const help = f.help(t);
          assert.ok(help.length > 20, `${s.id}.${f.id} ${t}`);
          assert.doesNotMatch(help, /undefined|NaN|— /);
          if (f.kind === "number" || f.kind === "decimal") assert.match(help, new RegExp(`\\b${f.right.replace(".", "\\.")}\\b`), `${s.id}.${f.id}: ${help}`);
        }
      }
});

test("practice can be tried again; a mystery gets one check, then moves on", () => {
  const wrongOnce = (s: LabStep) => (s.id === "mystery-read" ? { p: "1", n: "1", e: "1" } : allRight(s));
  const { steps, b } = play(3, wrongOnce);
  assert.equal(results(steps, b).filter((r) => r.right).length, 9);
  let c = must(steps, initialBench(), { type: "add", what: "p" });
  c = must(steps, c, { type: "answer", given: { charge: "0", mass: "about 1 amu", where: "the nucleus" } });
  assert.equal(stepOf(steps, c)!.id, "proton-card");
  assert.match(c.answers["proton-card"].charge.help!, /0 to \+1/);
  c = must(steps, c, { type: "answer", given: { charge: "+1" } });
  assert.equal(stepOf(steps, c)!.id, "neutron");
  assert.deepEqual(stumbles(steps, c).map((s) => s.id), ["proton-card"]);
});

test("the builder refuses with a reason, and is locked while a card asks about its atom", () => {
  const steps = makeSteps(1);
  const reason = (b: Bench, a: Action, on = steps) => {
    const r = apply(on, b, a);
    return isRefused(r) ? r.refused : null;
  };
  assert.equal(reason(initialBench(), { type: "remove", what: "n" }), "none_left");
  const card = must(steps, initialBench(), { type: "add", what: "p" });
  assert.equal(reason(card, { type: "add", what: "n" }), "card_first");
  assert.equal(reason(card, { type: "answer", given: {} }), "blank");
  assert.equal(reason({ ...initialBench(), counts: { p: 20, n: 0, e: 0 } }, { type: "add", what: "p" }, []), "full");
});

test("a step's atom goes in once, so coming back doesn't undo the student's work", () => {
  const steps = makeSteps(1);
  const at = steps.findIndex((s) => s.id === "build-s");
  let b: Bench = { ...initialBench(), done: steps.slice(0, at).map((s) => s.id) };
  b = must(steps, b, { type: "load" });
  b = must(steps, b, { type: "add", what: "n" });
  b = must(steps, b, { type: "load" });
  assert.ok(same(b.counts, { p: 16, n: 17, e: 16 }));
});

test("every part has steps, in order, and every atom fits the builder", () => {
  const steps = makeSteps(5);
  assert.deepEqual([...new Set(steps.map((s) => s.part))], PARTS.map((p) => p.id));
  assert.equal(new Set(steps.map((s) => s.id)).size, steps.length);
  for (const s of steps)
    for (const c of [s.load, s.goal, s.build, s.card && s.card.show === "target" ? s.card.atom : undefined])
      if (c) assert.ok(c.p <= MOST.p && c.n <= MOST.n && c.e <= MOST.e, s.id);
});

test("atomic masses: the notes' chlorine, step by step, and the periodic table's for the rest", () => {
  assert.deepEqual(CHLORINE.isotopes.map(relativeMass), ["26.49", "8.962"]);
  assert.deepEqual([CHLORINE, BORON, LITHIUM, COPPER, GALLIUM].map(atomicMass), ["35.45", "10.81", "6.94", "63.55", "69.72"]);
  for (const m of [CHLORINE, BORON, LITHIUM, COPPER, GALLIUM]) assert.ok(Math.abs(m.isotopes[0].percent + m.isotopes[1].percent - 100) < 1e-9);
});

test("an atomic mass may be rounded, but not left as percents or a plain average", () => {
  const steps = makeSteps(1);
  const s = steps.find((x) => x.id === "boron-mass")!;
  const b: Bench = { ...initialBench(), done: steps.slice(0, steps.indexOf(s)).map((x) => x.id) };
  const check = (given: Record<string, string>) => must(steps, b, { type: "answer", given }).answers["boron-mass"];
  const rounded = check({ "relative-1": "1.99", "relative-2": "8.82 amu", average: "10,811" });
  assert.ok(Object.values(rounded).every((a) => a.right));
  const wrong = check({ "relative-1": "199.199", "relative-2": "8.8", average: "10.51" });
  assert.match(wrong["relative-1"].help!, /the percent.*0\.199/);
  assert.equal(wrong["relative-2"].right, false);
  assert.match(wrong.average.help!, /plain average/);
});

test("an isotope built from its name gets help that fits a name", () => {
  const cl37 = { p: 17, n: 20, e: 17 };
  assert.match(whatsOff(cl37, { p: 17, n: 18, e: 17 }, true)!, /37 − 17 = 20/);
  assert.match(whatsOff(cl37, { p: 19, n: 18, e: 17 }, true)!, /always has 17/);
  assert.match(whatsOff(cl37, { p: 17, n: 20, e: 19 }, true)!, /only in neutrons/);
});

/** The bench as it is on reaching a step, with everything before it done right. */
function at(steps: LabStep[], id: string): Bench {
  const n = steps.findIndex((s) => s.id === id);
  return must(steps, { ...initialBench(), done: steps.slice(0, n).map((s) => s.id) }, { type: "load" });
}

test("a second one like it comes only after a miss or help, never after a clean first try", () => {
  const steps = makeSteps(1);
  for (const twin of steps.filter((s) => s.again)) {
    const first = steps.findIndex((s) => s.id === twin.again);
    assert.equal(steps[first + 1].id, twin.id, `${twin.id} follows its first one`);
    const s = steps[first];
    const finishIt = (b: Bench) => (s.build ? must(steps, buildTo(steps, b, s.build), { type: "check_atom" }) : must(steps, b, { type: "answer", given: allRight(s) }));
    assert.ok(finishIt(at(steps, s.id)).done.includes(twin.id), `${twin.id} is passed over`);
    const helped = finishIt(must(steps, at(steps, s.id), { type: "show" }));
    assert.equal(stepOf(steps, helped)!.id, twin.id);
    const back = lookBack(steps, twin)!;
    assert.ok(back.how.length && back.how.every((h) => h.length > 20), twin.id);
    // The answers can't be copied from the first one.
    if (s.fields && twin.fields) for (const f of twin.fields) assert.ok(!s.fields.some((g) => g.id === f.id && g.right === f.right && f.id !== "charge"), `${twin.id}.${f.id}`);
    if (s.build && twin.build) assert.ok(!same(s.build, twin.build));
  }
});

test("Show me how explains every practice card, and isn't offered on a mystery", () => {
  const steps = makeSteps(4);
  for (const s of steps.filter((x) => x.fields)) {
    const r = apply(steps, at(steps, s.id), { type: "show" });
    if (s.final || s.again) assert.ok(isRefused(r));
    else {
      assert.ok(!isRefused(r));
      for (const f of s.fields!) {
        assert.ok(r.state.answers[s.id][f.id].help!.length > 20, `${s.id}.${f.id}`);
        assert.doesNotMatch(r.state.answers[s.id][f.id].help!, /undefined|NaN|After ,/);
      }
      assert.ok(!r.state.done.includes(s.id));
    }
  }
});

test("the report tells what was put right on the second one from what wasn't", () => {
  const steps = makeSteps(1);
  let b = must(steps, at(steps, "valence"), { type: "answer", given: { valence: "4" } });
  b = must(steps, b, { type: "answer", given: { valence: "2" } });
  const clean = must(steps, b, { type: "answer", given: { valence: "5" } });
  assert.deepEqual(secondTries(steps, clean).fixed.map((s) => s.id), ["valence-again"]);
  const missed = must(steps, b, { type: "answer", given: { valence: "7" } });
  assert.deepEqual(secondTries(steps, missed).look.map((s) => s.id), ["valence-again"]);
});

test("help on a build stays, up to date, until that particle is right", () => {
  const steps = makeSteps(1);
  let b = must(steps, buildTo(steps, at(steps, "build-n"), { p: 7, n: 15, e: 0 }), { type: "check_atom" });
  b = must(steps, b, { type: "remove", what: "n" });
  assert.match(b.checks["build-n"].help!, /15 − 7 = 8.*You have 14/);
  b = buildTo(steps, b, { p: 7, n: 8, e: 0 });
  assert.equal(b.checks["build-n"].help, null);
});

test("a sum typed in a box is worked out", () => {
  const f: Field = { id: "a", label: "", kind: "decimal", within: 0.02, right: "10.81", help: () => "" };
  for (const t of ["10.01*0.199 + 11.01*0.801", "10.01 × 0.199 + 11.01 x 0.801", "(10.01*19.9+11.01*80.1)/100"]) assert.equal(tidy(f, t), "10.811", t);
  for (const t of ["10.01*", "ten", "5-9", ""]) assert.equal(tidy(f, t), null, t);
  assert.equal(atomicMass(SILVER), "107.87");
});

test("the periodic table's rows and columns, and a name typed for a symbol costs nothing", () => {
  assert.deepEqual([1, 2, 3, 8, 11, 18, 19].map((p) => Object.values(placeOf(p)).join()), ["1,1", "1,18", "2,1", "2,16", "3,1", "3,18", "4,1"]);
  assert.equal(TABLE_MASS.length, ELEMENTS.length);
  const step = makeSteps(1).find((s) => s.id === "table-read")!;
  const symbol = step.fields!.find((f) => f.id === "symbol")!;
  assert.equal(tidy(symbol, "Oxygen"), null);
  assert.equal(tidy(symbol, "o"), "O");
  assert.match(refusalText("not_a_symbol"), /one or two letters/);
});
