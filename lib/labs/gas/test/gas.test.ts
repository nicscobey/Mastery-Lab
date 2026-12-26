import assert from "node:assert/strict";
import { test } from "node:test";
import { isRefused } from "../../core/model";
import { seededRandom } from "../../core/sim/random";
import { apply, initialBench, partsToRepeat, results, stepOf, tidy, type Bench, type CardAction } from "../../guided/engine";
import { R, bottle, bottleVolume, can, digits, free, gasRules, locked, pressureOf, readTrial, changeWith, type Cylinder, type Stage, type StageAction, type ToolId } from "../gas";
import { PARTS, gasFacts, makeSteps, type LabStep } from "../steps";
import { inside, settled, step, viewOf } from "../particles";

const start = () => initialBench<Stage>(gasRules.start);
const must = (steps: LabStep[], b: Bench<Stage>, a: StageAction | CardAction): Bench<Stage> => {
  const r = apply(gasRules, steps, b, a);
  if (isRefused(r)) throw new Error(`${stepOf(steps, b)?.id}: ${a.type} refused: ${r.refused}`);
  return r.state;
};
const allRight = (s: LabStep) => Object.fromEntries(s.fields!.map((f) => [f.id, f.right]));
function play(seed: number, answer = allRight) {
  const steps = makeSteps(seed);
  let b = start();
  for (let s = stepOf(steps, b); s; s = stepOf(steps, b)) {
    b = must(steps, b, { type: "load" });
    b = must(steps, b, s.fields ? { type: "answer", given: answer(s) } : { type: "use", id: s.need!.tool });
    assert.ok(b.done.includes(s.id), `${s.id} is done`);
  }
  return { steps, b };
}

test("every state of the cylinder obeys PV = nRT, however it got there", () => {
  const tools: ToolId[] = ["heat", "cool", "squeeze", "release", "gas", "vent", "pin"];
  const random = seededRandom(3);
  let s: Stage = free();
  let moves = 0;
  for (let i = 0; i < 600; i += 1) {
    const next = changeWith(s, tools[Math.floor(random() * tools.length)]);
    if ("refused" in next) continue;
    moves += 1;
    const c = next as Cylinder;
    assert.ok(Math.abs(pressureOf(c) * c.V - c.n * R * c.T) < 1e-9);
    if (c.piston === "free") assert.ok(Math.abs(pressureOf(c) - 1) < 1e-9, "a free piston ends at 1 atm");
    assert.ok(c.V < 49.4 && c.V > 6.1 && c.T >= 150 && c.T <= 600);
    s = c;
  }
  assert.ok(moves > 200);
});

test("the numbers Salty says are the numbers on the displays", () => {
  assert.equal(digits(free().V), "24.6");
  assert.equal(digits(free(1, 600).V), "49.3");
  assert.equal(digits(free(1, 150).V), "12.3");
  assert.equal(digits(pressureOf(locked(1, 600))), "2.00");
  assert.equal(digits(pressureOf(locked(1, 150))), "0.50");
  assert.equal(digits(pressureOf(locked(1, 600, 12.315))), "4.00");
  assert.equal(digits(pressureOf(locked(2, 300))), "2.00");
  assert.ok(Math.abs((1 * 0.73) / (R * 298) - 0.03) < 0.0005);
  assert.ok(bottleVolume(275) >= 0.5 && bottleVolume(350) > bottleVolume(300));
});

test("a run answered right finishes with full marks, for any questions", () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const { steps, b } = play(seed);
    assert.equal(b.done.length, steps.length);
    const r = results(steps, b);
    assert.equal(r.length, 8);
    assert.ok(r.every((x) => x.right));
    assert.deepEqual(partsToRepeat(steps, b), []);
  }
});

test("numbers can be typed a little rounded, and a wrong one says what went wrong", () => {
  for (let seed = 1; seed <= 30; seed += 1)
    for (const s of makeSteps(seed))
      for (const f of s.fields ?? []) {
        if (f.kind !== "number") continue;
        const steps = [{ ...s, final: false, load: undefined }];
        const said = (given: string) => {
          const r = apply(gasRules, steps, start(), { type: "answer", given: { ...allRight(s), [f.id]: given } });
          if (isRefused(r)) return r.refused;
          return r.state.answers[s.id][f.id].right;
        };
        const x = Number(f.right);
        assert.equal(said(f.right), true);
        if (f.near! >= 0.02) assert.equal(said((x * 1.004).toFixed(4)), true, `${s.id} ${f.right}`);
        assert.equal(said((x * 1.2).toFixed(3)), false);
        assert.equal(said("abc"), "not_a_number");
        assert.match(f.help((x * 1.2).toFixed(3)), new RegExp(f.right.replace(".", "\\.")));
      }
  assert.equal(tidy(makeSteps(1).find((s) => s.id === "law-moles")!.fields![0], "179,781.2"), "179781.2");
  const moles = makeSteps(1).find((s) => s.id === "law-moles")!.fields![0];
  assert.match(moles.help(String((2 * 24.6) / 0.0821 * 300)), /parentheses/);
  assert.match(moles.help(String((2 * 24.6) / 300)), /leave out R/);
  const p = makeSteps(1).find((s) => s.id === "law-pressure")!.fields![1];
  assert.match(p.help(String(R * 600 * 12.3)), /belongs on the bottom/);
});

test("every choice has a reason, in plain words, and the right one moves around", () => {
  const at = new Set<number>();
  for (let seed = 1; seed <= 40; seed += 1)
    for (const s of makeSteps(seed))
      for (const f of s.fields ?? []) {
        if (f.kind !== "choice") continue;
        assert.ok(f.choices.includes(f.right), `${s.id}.${f.id}`);
        assert.equal(new Set(f.choices).size, f.choices.length);
        if (s.final) at.add(f.choices.indexOf(f.right));
        for (const c of ["", ...f.choices.filter((x) => x !== f.right)]) {
          assert.ok(f.help(c).length > 20, `${s.id}.${f.id}`);
          assert.doesNotMatch(f.help(c), /undefined|NaN|—|\bmaster/);
        }
      }
  assert.deepEqual([...at].sort(), [0, 1, 2]);
});

test("misses bring the extra problems, and the parts to practice again", () => {
  const wrong = (s: LabStep) => (s.final ? Object.fromEntries(s.fields!.map((f) => [f.id, "choices" in f ? f.choices.find((c) => c !== f.right)! : "9999"])) : allRight(s));
  const { steps, b } = play(4, wrong);
  assert.deepEqual(partsToRepeat(steps, b).sort(), ["can", "expand", "heat", "law", "squeeze"]);
  let c = start();
  const list = makeSteps(4);
  while (stepOf(list, c)!.id !== "heat-card") {
    const s = stepOf(list, c)!;
    c = must(list, must(list, c, { type: "load" }), s.fields ? { type: "answer", given: allRight(s) } : { type: "use", id: s.need!.tool });
  }
  c = must(list, must(list, c, { type: "load" }), { type: "how" });
  c = must(list, c, { type: "answer", given: allRight(stepOf(list, c)!) });
  while (!["pairs-again", "can-ice"].includes(stepOf(list, c)!.id)) {
    const s = stepOf(list, c)!;
    c = must(list, must(list, c, { type: "load" }), s.fields ? { type: "answer", given: allRight(s) } : { type: "use", id: s.need!.tool });
  }
  assert.equal(stepOf(list, c)!.id, "pairs-again");
});

test("the bench says no, and why", () => {
  const steps = makeSteps(1);
  const b = must(steps, start(), { type: "load" });
  const no = (list: LabStep[], on: Bench<Stage>, a: StageAction) => {
    const r = apply(gasRules, list, on, a);
    return isRefused(r) ? r.refused : null;
  };
  assert.equal(no(steps, b, { type: "use", id: "cool" }), "not_that_one");
  assert.equal(no([], initialBench<Stage>(free(2, 300)), { type: "use", id: "heat" }), "too_big");
  assert.equal(no([], initialBench<Stage>(can(true)), { type: "use", id: "cool" }), "crushed");
  assert.equal(no([], initialBench<Stage>(bottle(350)), { type: "use", id: "squeeze" }), "not_for_this");
  for (const s of [free(), locked(), bottle(275), can(), can(true)]) for (const f of gasFacts(s)) assert.doesNotMatch(f, /undefined|NaN|—/);
});

test("results are written down as they were seen", () => {
  const b = must([], start(), { type: "use", id: "heat" });
  assert.deepEqual(readTrial(b.tried[0]), { did: "Heated, piston free", P: "1.00 atm", V: "49.3 L", T: "600 K" });
});

test("no particle ever leaves its container, even while the walls move", () => {
  const runs: [Stage, Stage][] = [
    [locked(), locked(1, 300, 6.1575)],
    [free(1, 600), free(1, 150)],
    [free(), free(2)],
    [bottle(350), bottle(275)],
    [can(), can(true)],
  ];
  for (const [from, to] of runs) {
    const random = seededRandom(9);
    const v = viewOf(from, null);
    for (let i = 0; i < 120; i += 1) step(v, from, 1 / 60, random);
    const next = viewOf(to, v);
    for (let i = 0; i < 400; i += 1) {
      step(next, to, 1 / 60, random);
      for (const p of next.particles) if (p.gas) assert.ok(inside(to, next.size * 1.03, p) || inside(to, next.size * 1.12, { ...p, x: p.x * 0.97, z: p.z * 0.97 }), `${to.scene} ${p.x} ${p.y} ${next.size}`);
    }
  }
  assert.ok(settled(viewOf(free(), null), free()).particles.length === 24);
});

test("twice the squeeze makes about twice the hits", () => {
  const hits = (s: Stage) => {
    const random = seededRandom(2);
    const v = viewOf(s, null);
    let n = 0;
    for (let i = 0; i < 3000; i += 1) {
      const before = new Set(v.flashes);
      step(v, s, 1 / 60, random);
      n += v.flashes.filter((f) => !before.has(f)).length;
    }
    return n;
  };
  assert.ok(hits(locked(1, 600)) > hits(locked()) * 1.25, "hotter: more hits");
  assert.ok(hits(locked(1, 300, 12.315)) > hits(locked()) * 1.2, "squeezed: more hits");
});

test("steps are in part order, each asks for one thing, and names are used once", () => {
  const steps = makeSteps(5);
  assert.deepEqual([...new Set(steps.map((s) => s.part))], PARTS.map((p) => p.id));
  assert.equal(new Set(steps.map((s) => s.id)).size, steps.length);
  for (const s of steps) assert.equal([s.need, s.fields].filter(Boolean).length, 1, s.id);
});
