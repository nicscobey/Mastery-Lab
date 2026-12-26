import assert from "node:assert/strict";
import { test } from "node:test";
import { isRefused } from "../../core/model";
import { cancel, unitLeft } from "../chain";
import { CLOSE_G, makeSteps, whatsOff, type Field, type LabStep } from "../steps";
import { amountMoved, apply, isDone, missed, redoChallenge, balanceText, gramsIn, initialBench, readNumber, results, stepOf, stumbles, tidy, type Action, type Bench, type Size } from "../model";
import { SUBSTANCES, formulaOf, molarMass, molesOf, sci, three } from "../substances";

const must = (steps: LabStep[], b: Bench, a: Action): Bench => {
  const r = apply(steps, b, a);
  if (isRefused(r)) throw new Error(`${a.type} refused: ${r.refused}`);
  return r.state;
};
/** Scoops, then spoonfuls, then pinches, as a student would. */
export function weighOut(steps: LabStep[], b0: Bench, s: LabStep): Bench {
  const of = s.weigh?.of ?? s.fill!;
  const target = s.weigh?.grams ?? molarMass(SUBSTANCES[of]);
  let b = b0;
  for (let guard = 0; guard < 200 && !b.done.includes(s.id); guard += 1) {
    const off = target - gramsIn(b);
    if (Math.abs(off) <= CLOSE_G) return b;
    const size: Size = Math.abs(off) > 11 ? "scoop" : Math.abs(off) > 1.1 ? "spoon" : "pinch";
    b = must(steps, b, off > 0 ? { type: "add", of, size } : { type: "remove", size });
  }
  return b;
}
const allRight = (fields: Field[]) => Object.fromEntries(fields.map((f) => [f.id, f.right]));

function play(seed: number, answer: (f: Field[], s: LabStep) => Record<string, string> = allRight) {
  const steps = makeSteps(seed);
  let b = initialBench();
  for (let guard = 0; guard < 100; guard += 1) {
    const s = stepOf(steps, b);
    if (!s) break;
    b = must(steps, b, { type: "load" });
    if (s.press) b = must(steps, b, { type: s.press });
    else if (s.fill) b = weighOut(steps, b, s);
    else if (s.weigh) b = must(steps, weighOut(steps, b, s), { type: "check_sample" });
    else b = must(steps, b, { type: "answer", given: answer(s.fields!(b), s) });
    assert.ok(b.done.includes(s.id), `${s.id} is done`);
  }
  return { steps, b };
}

test("a perfect run finishes every step with every challenge box right, for every seed", () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const { steps, b } = play(seed);
    assert.ok(steps.every((s) => isDone(s, b)));
    assert.ok(!b.done.some((id) => id.endsWith("-2")), "no extra practice after a perfect run");
    const r = results(steps, b);
    assert.equal(r.length, 8);
    assert.ok(r.every((x) => x.right), JSON.stringify(r.filter((x) => !x.right)));
    assert.equal(stumbles(steps, b).length, 0);
  }
});

test("molar masses and conversions match the class notes", () => {
  const m = (id: keyof typeof SUBSTANCES) => molarMass(SUBSTANCES[id]);
  assert.deepEqual([m("al"), m("nacl"), m("water"), m("cu"), m("nahco3"), m("citric")], [26.982, 58.443, 18.015, 63.546, 84.006, 192.123]);
  // 30 g of NaCl is 0.51332067 mol in the notes.
  assert.equal(molesOf(SUBSTANCES.nacl, 30).toFixed(8), "0.51332067");
  assert.deepEqual(["water", "nahco3", "citric"].map((id) => formulaOf(SUBSTANCES[id as "water"])), ["H₂O", "NaHCO₃", "C₆H₈O₇"]);
  assert.deepEqual([three(0.05), three(13.466), three(9.996), three(104.2), sci(1.806e23), sci(9.999e22)], ["0.0500", "13.5", "10.0", "104", "1.81 × 10²³", "1.00 × 10²³"]);
});

test("every number in Salty's lines and on the cards is what the math gives", () => {
  const text = (id: string) => {
    const s = makeSteps(1).find((x) => x.id === id)!;
    return s.say.map((l) => (typeof l.text === "string" ? l.text : l.text(initialBench()))).join(" ") + JSON.stringify([s.worked]);
  };
  assert.equal(three(0.25 * 58.443), "14.6");
  assert.match(text("moles-mass"), /14\.6/);
  assert.equal(three(12 / 26.982), "0.445");
  assert.match(text("mass-moles"), /0\.445/);
  assert.match(text("moles-particles"), /1\.81 × 10²³/);
  assert.match(text("particles-moles"), /0\.0500/);
  assert.match(text("particles-mass"), /0\.748.*13\.5/);
  assert.match(text("mass-particles"), /1\.03 × 10²³/);
});

test("the units that cancel are the ones on both sides", () => {
  const { nacl } = SUBSTANCES;
  assert.equal(unitLeft("mol", ["g/mol"], nacl), "g");
  assert.equal(unitLeft("mol", ["mol/g"], nacl), "mol × mol / g");
  assert.equal(unitLeft("g", ["mol/g", "p/mol"], nacl), "formula units");
  assert.deepEqual([...cancel("g", ["mol/g", null]).crossedTop], [-1]);
});

test("a wrong answer always gets help that states the right one, and practice can be tried again", () => {
  const steps = makeSteps(3);
  let b = initialBench();
  for (let s = stepOf(steps, b); s; s = stepOf(steps, b)) {
    b = must(steps, b, { type: "load" });
    if (s.press) b = must(steps, b, { type: s.press });
    else if (s.fill) b = weighOut(steps, b, s);
    else if (s.weigh) {
      b = must(steps, b, { type: "add", of: s.weigh.of, size: "pinch" });
      const wrong = must(steps, b, { type: "check_sample" });
      assert.ok(wrong.checks[s.id].help);
      b = s.final ? wrong : must(steps, weighOut(steps, wrong, s), { type: "check_sample" });
    } else {
      const fields = s.fields!(b);
      for (const f of fields) {
        const tries = f.kind === "choice" ? f.choices.filter((c) => c !== f.right) : f.kind === "factor" ? ["g/mol", "mol/g", "p/mol", "mol/p"].filter((c) => c !== f.right) : f.kind === "sci" ? ["1.1e2", `${f.right.split("e")[0]}e22`] : ["1.23", "7"];
        for (const t of tries) {
          const help = f.help(t);
          assert.ok(help.length > 20 && !/NaN|undefined|Infinity/.test(help), `${s.id}.${f.id}: ${help}`);
          if (f.id === "size") assert.ok(help.includes("one mole"));
          if (f.kind === "number") assert.ok(help.includes(f.right), `${s.id}.${f.id} states ${f.right}: ${help}`);
          if (f.kind === "sci") assert.ok(help.includes(sci(f.value)), `${s.id}.${f.id}: ${help}`);
        }
      }
      if (!s.final) {
        const wrong = Object.fromEntries(fields.map((f) => [f.id, f.kind === "choice" ? f.choices.find((c) => c !== f.right)! : f.kind === "factor" ? (f.right === "g/mol" ? "mol/g" : "g/mol") : f.kind === "sci" ? "1.11e5" : "999"]));
        const after = must(steps, b, { type: "answer", given: wrong });
        assert.ok(!after.done.includes(s.id));
        b = must(steps, after, { type: "answer", given: allRight(fields) });
        assert.ok(b.done.includes(s.id));
      } else b = must(steps, b, { type: "answer", given: allRight(fields) });
    }
  }
  assert.ok(stumbles(steps, b).length > 8);
  assert.equal(b.done.filter((id) => id.endsWith("-2")).length, 8, "one more of each kind missed, and only one");
  assert.equal(results(steps, b).filter((r) => !r.right).length, 2);
});

test("help names the usual slips", () => {
  const { b, steps } = play(1);
  const field = (step: string, id: string) => steps.find((s) => s.id === step)!.fields!(b).find((f) => f.id === id)!;
  assert.match(field("moles-mass", "f1").help("mol/g"), /upside down/);
  assert.match(field("moles-mass", "a1").help(String(0.4 / 26.982)), /You divided/);
  assert.match(field("moles-mass", "a1").help("11"), /rounded too far/);
  assert.match(field("moles-particles", "a1").help("2.71e22"), /exponent/);
  assert.match(field("particles-moles", "a1").help("15"), /decimal point/);
  assert.match(field("molar-water", "part-H").help("1.008"), /That's one H/);
  assert.match(field("molar-water", "molar").help("17.007"), /counted each element once/);
});

test("rounding along the way is fine; the wrong conversion isn't", () => {
  const { b, steps } = play(1);
  const at = (step: string): Bench => ({ ...b, done: b.done.slice(0, b.done.indexOf(step)), answers: {} });
  const ok = (step: string, id: string, given: string) => must(steps, at(step), { type: "answer", given: { ...allRight(steps.find((s) => s.id === step)!.fields!(at(step))), [id]: given } }).answers[step][id].right;
  assert.ok(ok("particles-mass", "a2", "8.96") && ok("particles-mass", "a2", "8.95"));
  assert.ok(ok("moles-mass", "a1", "10.79") && ok("moles-mass", "a1", "10.8"));
  assert.ok(!ok("moles-mass", "a1", "11"));
  assert.ok(ok("mass-particles", "a1", "2.42e23") && !ok("mass-particles", "a1", "2.42e22"));
});

test("typed numbers are read as they're meant", () => {
  assert.deepEqual(["13.5 g", " .25", "1,204", "0,445 mol", "18.015 g/mol", "abc", "-2", ""].map(readNumber), ["13.5", ".25", "1204", "0.445", "18.015", null, null, null]);
  const f = makeSteps(1).find((s) => s.id === "moles-particles")!.fields!(initialBench())[1];
  assert.deepEqual(tidy(f, "2.71e23"), { ok: "2.71e23" });
  assert.deepEqual(tidy(f, "27.1e22"), { no: "sci_form" });
  assert.deepEqual(tidy(f, "2.71e"), { no: "sci_blank" });
  assert.deepEqual(tidy(f, "e"), { no: "blank" });
});

test("the bench: goggles, tare, no mixing, a full boat, and a sample that's locked while a card asks about it", () => {
  const free: LabStep[] = [];
  const no = (b: Bench, a: Action, steps = free) => {
    const r = apply(steps, b, a);
    return isRefused(r) ? r.refused : null;
  };
  let b = initialBench();
  assert.equal(balanceText(b), "2.31");
  assert.equal(no(b, { type: "add", of: "al", size: "scoop" }), "goggles_first");
  b = must(free, b, { type: "goggles" });
  assert.equal(no(b, { type: "add", of: "al", size: "scoop" }), "tare_first");
  b = must(free, b, { type: "tare" });
  assert.equal(balanceText(b), "0.00");
  assert.equal(no(b, { type: "remove", size: "pinch" }), "none_left");
  b = must(free, b, { type: "add", of: "al", size: "scoop" });
  assert.equal(no(b, { type: "add", of: "nacl", size: "scoop" }), "mixed");
  while (!no(b, { type: "add", of: "al", size: "scoop" })) b = must(free, b, { type: "add", of: "al", size: "scoop" });
  assert.equal(no(b, { type: "add", of: "al", size: "scoop" }), "full");
  b = must(free, b, { type: "empty" });
  assert.equal(gramsIn(b), 0);
  const { steps, b: end } = play(1);
  const card = { ...end, done: end.done.slice(0, end.done.indexOf("mass-moles")) };
  assert.equal(no(card, { type: "add", of: "nacl", size: "pinch" }, steps), "card_first");
});

test("a pinch can always land inside the window, and a sample just outside is refused", () => {
  for (let i = 0; i < 500; i += 1) assert.ok(amountMoved("pinch", i) < 2 * CLOSE_G);
  const w = { of: "al" as const, grams: 10.7928, amount: "", how: "" };
  assert.equal(whatsOff(w, "al", 10.89), null);
  assert.match(whatsOff(w, "al", 11.2)!, /Take out 0\.4 g/);
  assert.match(whatsOff(w, "nacl", 10.8)!, /needs aluminum/);
  assert.match(whatsOff(w, null, 0)!, /empty/);
});

test("after a miss or Show me, one more like it with new numbers; a number built on a mistake isn't given away", () => {
  const steps = makeSteps(1);
  const { b: end } = play(1);
  const at = (id: string): Bench => ({ ...end, done: end.done.slice(0, end.done.indexOf(id)), answers: {}, recorded: {} });
  let b = must(steps, at("moles-mass"), { type: "answer", given: { f1: "mol/g", a1: "0.0148" } });
  assert.match(b.answers["moles-mass"].f1.help!, /upside down/);
  assert.equal(b.answers["moles-mass"].a1.help, "Fix the conversion factor first. Then do the math again.");
  b = must(steps, b, { type: "answer", given: { f1: "g/mol", a1: "10.8" } });
  assert.equal(stepOf(steps, b)!.id, "moles-mass-2");
  b = must(steps, b, { type: "answer", given: { f1: "g/mol", a1: "8.77" } });
  assert.equal(stepOf(steps, b)!.id, "weigh-al");

  b = must(steps, at("molar-water"), { type: "show_me" });
  assert.ok(missed("molar-water", b));
  b = must(steps, b, { type: "answer", given: { "part-H": "2.016", "part-O": "15.999", molar: "18.015" } });
  assert.equal(stepOf(steps, b)!.id, "molar-water-2");
  assert.ok(isRefused(apply(steps, at("final-mass-moles"), { type: "show_me" })), "the challenge can't be shown");
});

test("the challenge again: new numbers every time, and the practice stays done", () => {
  for (let seed = 1; seed < 30; seed += 1) {
    const given = [0, 1, 2].map((round) => makeSteps(seed, round).filter((s) => s.final).map((s) => JSON.stringify([s.ask, s.weigh, s.load])));
    for (const i of [0, 1, 2, 3, 4, 5, 6]) assert.equal(new Set(given.map((g) => g[i])).size, 3, given.map((g) => g[i]).join());
  }
  const { steps, b } = play(4);
  const back = redoChallenge(steps, b);
  assert.equal(stepOf(makeSteps(4, 1), back)!.id, "final-weigh-moles");
  assert.equal(results(steps, back).filter((r) => r.right).length, 0);
  assert.ok(back.done.includes("compare-mass"));
});
