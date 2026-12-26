import assert from "node:assert/strict";
import { test } from "node:test";
import { calculate } from "../calc";
import { AMMONIA, LIMIT_PROBLEMS, MASS_PROBLEMS, WORKED, WORKED_LIMIT, equationText, saltReaction, sig, type Reaction } from "../chem";
import { makeSteps, ownActual, ownLimit, ownMass, ownPercent } from "../lesson";
import { balanceShows, feel, looksDry } from "../model";
import { apply, newRun, results, stepOf, tick, type Run, type RunAction } from "../run";

/** A careful student: every step to the end. `wrong` answers each practice card wrong first. */
export function play(seed: number, wrong = false, until: string | null = null): Run {
  const steps = makeSteps(seed);
  let r = newRun(seed, "guided");
  const must = (a: RunAction) => {
    const x = apply(steps, r, a);
    assert.equal(x.refused, undefined, `${stepOf(steps, r)?.id}: ${a.type} refused: ${x.refused}`);
    r = x.run;
  };
  const wait = (f: () => boolean) => {
    for (let i = 0; i < 4000 && !f(); i += 1) r = tick(steps, r, 1);
    assert.ok(f(), `${stepOf(steps, r)?.id}: waited too long`);
  };
  const record = (field: "dish" | "dish_carbonate" | "dry") => {
    wait(() => balanceShows(r.bench).steady);
    must({ type: "record_mass", field, typedG: balanceShows(r.bench).showing });
  };
  for (let s = stepOf(steps, r); s && s.id !== until; s = stepOf(steps, r)) {
    const id = s.id;
    if (s.fields) {
      const fields = s.fields(r.bench);
      if (wrong && !s.final) {
        must({ type: "answer", given: Object.fromEntries(fields.map((f) => [f.id, f.kind === "choice" ? f.choices.find((c) => c !== f.right)! : "999"])) });
        for (const f of fields) assert.ok(r.answers[id][f.id].help, `${id}.${f.id} has help`);
      }
      must({ type: "answer", given: Object.fromEntries(fields.map((f) => [f.id, f.right])) });
    } else if (id === "goggles") must({ type: "goggles" });
    else if (id === "weigh-dish") record("dish");
    else if (id === "carbonate") {
      while (r.bench.carbonateG < 1.5) must({ type: "scoop" });
      record("dish_carbonate");
    } else if (id === "acid" || id === "extra-acid") must({ type: "squeeze", squeezes: 1 });
    else if (id.startsWith("heat")) {
      must({ type: "plate", setting: "medium" });
      wait(() => (id === "heat-1" ? looksDry(r.bench) : r.bench.heatedSinceWeighing >= 120));
      must({ type: "plate", setting: "off" });
    } else if (s.to && r.bench.dishAt !== s.to) {
      must({ type: "move_dish", to: s.to, tongs: true });
      if (s.to === "mat") wait(() => feel(r.bench.tempC) === "cool");
    } else if (id.startsWith("weigh")) record("dry");
    else assert.fail(`stuck at ${id}`);
    assert.ok(r.done.includes(id) || stepOf(steps, r) === s, id);
  }
  return r;
}

test("a careful run finishes with every problem right, whatever the seed", () => {
  const variants = new Set<string>();
  for (let seed = 1; seed <= 120; seed += 1) {
    const r = play(seed, seed % 2 === 0);
    variants.add(r.bench.r.variant);
    const steps = makeSteps(seed);
    const all = results(steps, r);
    assert.equal(all.length, 8);
    assert.ok(all.every((x) => x.right), `seed ${seed}`);
    const pct = ownPercent(r.bench);
    assert.ok(pct >= 94 && pct <= 100.5, `seed ${seed}: ${pct}%`);
    // What they worked out agrees with what they saw: the powder ran out, acid was left.
    const l = ownLimit(r.bench);
    assert.equal(l.limiting, 0, `seed ${seed}`);
    assert.ok(l.left >= 0.002, `seed ${seed}: ${l.left} left`);
  }
  assert.equal(variants.size, 2);
});

test("equations balance", () => {
  const atoms = (formula: string) => {
    const n: Record<string, number> = {};
    for (const [, el, sub] of formula.matchAll(/([A-Z][a-z]?)([₀-₉]*)/g)) n[el] = (n[el] ?? 0) + (sub ? Number([...sub].map((c) => c.charCodeAt(0) - 0x2080).join("")) : 1);
    return n;
  };
  const all: Reaction[] = [AMMONIA, saltReaction("bicarbonate"), saltReaction("carbonate"), ...MASS_PROBLEMS.map((p) => p.m.reaction), ...LIMIT_PROBLEMS.map((p) => p.l.reaction)];
  for (const r of all) {
    const net: Record<string, number> = {};
    let grams = 0;
    for (const x of r.species) {
      for (const [el, k] of Object.entries(atoms(x.formula))) net[el] = (net[el] ?? 0) + (x.made ? 1 : -1) * x.coef * k;
      grams += (x.made ? 1 : -1) * x.coef * x.molarMass;
    }
    assert.ok(Object.values(net).every((k) => k === 0), equationText(r));
    assert.ok(Math.abs(grams) < 0.1, `${equationText(r)}: molar masses off by ${grams}`);
  }
});

test("the worked examples say what the cards say", () => {
  assert.deepEqual([sig(WORKED.mol), sig(WORKED.toMol), sig(WORKED.toGrams)], ["0.200", "0.400", "6.81"]);
  assert.deepEqual([WORKED_LIMIT.limiting, sig(WORKED_LIMIT.makes[1]), sig(WORKED_LIMIT.used), sig(WORKED_LIMIT.left)], [1, "0.300", "0.150", "0.0500"]);
  assert.deepEqual(MASS_PROBLEMS.map((p) => sig(p.m.toGrams)), ["3.20", "32.9", "10.8"]);
  assert.deepEqual(LIMIT_PROBLEMS.map((p) => [p.l.reaction.species[p.l.limiting].formula, sig(p.l.makes[p.l.limiting]), sig(p.l.left)]), [["Br₂", "0.500", "0.100"], ["SO₂", "0.500", "0.150"], ["Mg", "0.300", "0.100"]]);
});

test("help names the mistake that was made", () => {
  const r = play(4, false, "own-grams");
  const steps = makeSteps(4);
  const b = r.bench;
  const m = ownMass(b);
  const help = (id: string, field: string, given: number) => steps.find((s) => s.id === id)!.fields!(b).find((f) => f.id === field)!.help(String(given));
  assert.match(help("own-moles", "moles", m.grams * m.reaction.species[0].molarMass), /You multiplied/);
  assert.match(help("own-moles", "moles", m.reaction.species[0].molarMass / m.grams), /upside down/);
  assert.match(help("own-grams", "grams", m.toMol / 58.44), /You divided/);
  const mass = MASS_PROBLEMS[4 % 3].m; // propane: 1 to 3
  assert.match(help("alone-mass", "ratio", mass.mol), /coefficients aren't the same/);
  assert.match(help("alone-mass", "ratio", mass.mol / 3), /upside down/);
});

test("the bench waits its turn, and slips are counted but refused", () => {
  const steps = makeSteps(7);
  let r = newRun(7, "guided");
  const x = apply(steps, r, { type: "move_dish", to: "balance", tongs: false });
  assert.equal(x.refused, "no_goggles");
  r = apply(steps, x.run, { type: "goggles" }).run;
  assert.equal(apply(steps, r, { type: "squeeze", squeezes: 1 }).refused, "not_now");
  r = play(7, false, "cool-1");
  const hot = apply(steps, r, { type: "move_dish", to: "mat", tongs: false });
  assert.equal(hot.refused, "hot_by_hand");
  assert.equal(hot.run.slips.hot_by_hand, 1);
  r = play(7, false, "own-moles");
  assert.equal(apply(steps, r, { type: "answer", given: { moles: "" } }).refused, "blank");
  assert.equal(apply(steps, r, { type: "answer", given: { moles: "about 2" } }).refused, "not_a_number");
  assert.ok(ownActual(play(7).bench) > 1);
});

test("a missed problem brings a second one like it, and the better one counts", () => {
  const steps = makeSteps(5);
  const answer = (r: Run, id: string, given: Record<string, string>, show = false) => {
    assert.equal(stepOf(steps, r)!.id, id);
    const x = apply(steps, r, { type: "answer", given, show });
    assert.equal(x.refused, undefined);
    return x.run;
  };
  const right = (r: Run) => Object.fromEntries(stepOf(steps, r)!.fields!(r.bench).map((f) => [f.id, f.right]));
  let r = play(5, false, "alone-mass");
  // Stuck: left blank and shown how, then the second one right.
  r = answer(r, "alone-mass", {}, true);
  assert.ok(Object.values(r.answers["alone-mass"]).every((a) => a.shown && a.help && !a.right));
  r = answer(r, "alone-mass-2", right(r));
  r = answer(r, "alone-limit", right(r));
  r = answer(r, "alone-yield", right(r));
  assert.equal(stepOf(steps, r), undefined);
  const all = results(steps, r);
  assert.equal(all.length, 8);
  assert.ok(all.every((x) => x.right));
});

test("a wrong first number carried on by the right steps loses only that number", () => {
  const steps = makeSteps(5);
  const r = play(5, false, "alone-mass");
  const m = MASS_PROBLEMS[5 % 3].m;
  const [a, z] = [m.reaction.species[m.from], m.reaction.species[m.to]];
  const mol = 0.123;
  const ratio = (mol * z.coef) / a.coef;
  const x = apply(steps, r, { type: "answer", given: { moles: String(mol), ratio: ratio.toPrecision(3), grams: (ratio * z.molarMass).toPrecision(3) } }).run;
  assert.deepEqual(Object.values(x.answers["alone-mass"]).map((y) => y.right), [false, true, true]);
  assert.match(x.answers["alone-mass"].grams.note!, /Right step/);
  assert.equal(stepOf(steps, x)!.id, "alone-mass-2");
});

test("a subscript used as a coefficient is named", () => {
  const steps = makeSteps(4); // propane, C₃H₈ + 5 O₂ → 3 CO₂ + 4 H₂O
  const m = MASS_PROBLEMS[4 % 3].m;
  const f = steps.find((s) => s.id === "alone-mass")!.fields!(play(4, false, "own-moles").bench).find((x) => x.id === "ratio")!;
  assert.match(f.help(String(m.mol * 2)), /The 2 in CO₂ is a subscript/);
});

test("the calculator", () => {
  assert.equal(calculate("2 + 3 × 4"), 14);
  assert.equal(calculate("(46.62 − 44.18) ÷ 2"), (46.62 - 44.18) / 2);
  assert.equal(calculate("1.90/105.99"), 1.9 / 105.99);
  for (const t of ["", "2 +", "2 ÷ 0", "(2", "abc", "2 3 a"]) assert.equal(calculate(t), null, t);
});
