import assert from "node:assert/strict";
import { test } from "node:test";
import { massAfter, massBefore, reading, applyTool, cleanBench } from "../bench";
import { SUB, fewestTests, fits, gasMistake, gasOf, isRightGas, lostOf, typedGrams } from "../chem";
import { ALL_CHECKS } from "../checks";
import { SUBSTANCES, TEST_IDS, type Jar, type SubId, type TestId } from "../constants";
import { act, actionOf, canHandIn, freshState, replay, type Action } from "../model";
import { drawJar, parseCase, parseDrafts, parseSavedInvestigation, scoreToSign, investigationScore } from "../saved";
import { missedPredictions, modelProof, scoreOf } from "../scoring";
import { playJar, player, rightOption } from "./play";

const jarOf = (jar: SubId, powderG = 2): Jar => ({ jar, powderG, baseG: 148.37 });
const SMART: TestId[] = ["acid", "weigh", "conduct", "mix"];
const PLAIN: TestId[] = ["water", "conduct", "acid", "weigh", "mix", "flame"];
const SLOW: TestId[] = ["water", "flame", "conduct", "mix", "acid", "weigh"];

test("every jar can be solved within four tests, and each test splits the six", () => {
  for (const s of SUBSTANCES) assert.ok(fewestTests(s) <= 4, s);
  for (const t of TEST_IDS) assert.ok(new Set(SUBSTANCES.map((s) => fits(t, s, "NaCl"))).size === 2, t);
});

test("the CO₂ masses are right, and the balance tells the two sodium ones apart", () => {
  assert.equal(gasOf("Na2CO3", 2).toFixed(3), "0.830");
  assert.equal(gasOf("NaHCO3", 2).toFixed(3), "1.048");
  assert.equal(gasOf("CaCO3", 2).toFixed(3), "0.879");
  assert.equal(gasOf("sugar", 2), 0);
  for (const m of [2, 2.4, 2.5, 3]) {
    const seen = (["Na2CO3", "NaHCO3", "CaCO3"] as const).map((s) => lostOf(s, m));
    assert.equal(new Set(seen).size, 3);
    // What's seen is always nearest its own calculated mass.
    (["Na2CO3", "NaHCO3", "CaCO3"] as const).forEach((s, i) => {
      const nearest = (["Na2CO3", "NaHCO3", "CaCO3"] as const).toSorted((a, b) => Math.abs(gasOf(a, m) - seen[i]) - Math.abs(gasOf(b, m) - seen[i]))[0];
      assert.equal(nearest, s);
    });
  }
});

test("typed masses: numbers, calculations and units; each usual mistake is named", () => {
  for (const t of ["0.830", "0.83 g", "2.00/105.99*44.01", "2.00 ÷ 105.99 × 44.01", "0,830 g CO2"]) assert.ok(isRightGas("Na2CO3", 2, typedGrams(t)), t);
  for (const t of ["", "abc", "2//3", "g"]) assert.ok(Number.isNaN(typedGrams(t)), t);
  const say = (v: number) => gasMistake("Na2CO3", 2, v);
  assert.match(say(2 / 105.99), /moles of Na₂CO₃/);
  assert.match(say(2), /mass of the powder/);
  assert.match(say(1.661), /twice as much/);
  assert.match(say(2 * 105.99), /Don’t multiply/);
  assert.match(say(gasOf("NaHCO3", 2)), /answer for NaHCO₃/);
  assert.match(say(7), /divide by 105.99/);
});

test("quick checks: one right answer each, a reason for every wrong one, and never all in the same place", () => {
  assert.equal(new Set(ALL_CHECKS.map((c) => c.id)).size, ALL_CHECKS.length);
  assert.equal(ALL_CHECKS.length, 15);
  for (const c of ALL_CHECKS) assert.equal(c.options.filter((o) => !o.help).length, 1, c.id);
  const places = ALL_CHECKS.map((c) => c.options.findIndex((o) => !o.help));
  for (const at of [0, 1, 2]) assert.ok(places.filter((p) => p === at).length >= 3, `place ${at}`);
});

test("the bench refuses what wouldn't work, and says why", () => {
  const b = cleanBench();
  const why = (t: TestId, log: typeof b.log, tool: Parameters<typeof applyTool>[3], jar: SubId = "NaCl", beforeOk = false) => {
    const r = applyTool(t, { ...b, log, beforeOk }, jar, tool);
    return "why" in r ? r.why : "ok";
  };
  assert.match(why("water", [], "rod"), /Both still have/);
  assert.match(why("water", [], "burner"), /don’t need that/);
  assert.match(why("conduct", ["powder"], "tester"), /dry powder never conducts/);
  assert.match(why("mix", ["powder", "water", "rod"], "carbonate", "CaCO3"), /Filter it first/);
  assert.equal(why("mix", ["powder", "water", "rod"], "carbonate", "NaCl"), "ok");
  assert.match(why("weigh", ["powder"], "dish"), /mass before/);
  assert.equal(why("weigh", ["powder"], "dish", "NaCl", true), "ok");
  const j = jarOf("Na2CO3");
  assert.deepEqual(reading(j, [], 0), { grams: 148.37, steady: true });
  assert.equal(reading(j, ["powder"], 0).grams, massBefore(j));
  assert.equal(reading(j, ["powder", "dish"], 2).steady, false);
  assert.equal(reading(j, ["powder", "dish"], 9).grams, massAfter(j));
});

for (const jar of SUBSTANCES)
  test(`${jar}: played every way, it ends in a proof that can be handed in, and the log gives the same state`, () => {
    for (const order of [SMART, PLAIN, SLOW])
      for (const wrong of [false, true]) {
        const j = jarOf(jar, 2.4);
        const p = playJar(j, order, wrong);
        const label = `${order.join()} ${wrong}`;
        assert.equal(p.state.stage, "case", label);
        assert.ok(canHandIn(p.state), label);
        // A refusal isn't logged; what's logged gives the same investigation back, messages too.
        const sent = JSON.parse(JSON.stringify(p.events));
        assert.deepEqual(replay(sent, j), p.state, label);
        const score = scoreOf(p.state, null);
        assert.equal(score.points, wrong ? 0 : 8 - Math.max(0, p.state.ran.length - 4), label);
        assert.equal(score.total, null);
        for (const text of [modelProof(p.state.made!, j), ...missedPredictions(p.state, j).flatMap((m) => [m.title, m.why])]) assert.doesNotMatch(text, /undefined|NaN|null/);
        assert.ok(p.events.length < 200);
        for (const e of sent) assert.ok(JSON.stringify(e.detail).length < 2000);
      }
  });

test("steps can't be skipped: no start, bench, ruling or case without the quick check before it", () => {
  const j = jarOf("Na2CO3");
  const g = player(j);
  assert.equal(g.go({ type: "case_started" }), false);
  assert.match(g.p.state.note, /quick checks/);
  g.start();
  g.go({ type: "test_picked", test: "acid" });
  assert.equal(g.go({ type: "test_run" }), false);
  g.go({ type: "predicted", guesses: Object.fromEntries(SUBSTANCES.map((s) => [s, { v: ["Na2CO3", "NaHCO3", "CaCO3"].includes(s) ? "y" : "n" }])) });
  assert.equal(g.go({ type: "test_run" }), false);
  assert.match(g.p.state.note, /quick check/);
  g.go({ type: "check_answered", id: "acid-before", pick: rightOption("acid-before") });
  assert.ok(g.go({ type: "test_run" }));
  assert.equal(g.go({ type: "observed", v: "y" }), false);
  g.go({ type: "tool_used", tool: "powder" });
  g.go({ type: "tool_used", tool: "acid" });
  assert.ok(g.go({ type: "observed", v: "y" }));
  assert.equal(g.go({ type: "ruled_out", subs: ["NaCl", "MgSO4", "sugar"] }), false);
});

test("a prediction that can't be read isn't a miss; the working shows after two misses, or when asked for", () => {
  const j = jarOf("Na2CO3");
  const g = player(j);
  g.start();
  g.runTest("acid");
  g.go({ type: "test_picked", test: "weigh" });
  const guess = (g1: string): Action => ({ type: "predicted", guesses: { Na2CO3: { v: "y", g: g1 }, NaHCO3: { v: "y", g: "1.05" }, CaCO3: { v: "y", g: "0.879" } } });
  g.go(guess("lots"));
  assert.equal(g.p.state.firstGuess["weigh:Na2CO3"], undefined);
  g.go(guess("2"));
  assert.equal(g.p.state.firstGuess["weigh:Na2CO3"], false);
  assert.equal(g.p.state.worked.Na2CO3, undefined);
  g.go(guess("3"));
  assert.equal(g.p.state.worked.Na2CO3, true);
  g.go(guess("0.83"));
  assert.equal(g.p.state.right["weigh:Na2CO3"], true);
  const h = player(j);
  h.start();
  h.runTest("acid");
  h.go({ type: "test_picked", test: "weigh" });
  h.go({ type: "grams_shown", sub: "Na2CO3" });
  assert.equal(h.p.state.firstGuess["weigh:Na2CO3"], false);
});

test("a made-up log earns nothing it didn't do", () => {
  const j = jarOf("Na2CO3");
  assert.equal(scoreOf(freshState(), null).points, 0);
  const forged = [
    { type: "case_made", detail: { who: "Na2CO3", run: "NaHCO3", by: "weigh" } },
    { type: "ruled_out", detail: { subs: ["NaCl"] } },
    { type: "predicted", detail: { guesses: { NaCl: { v: "maybe" } } } },
    { type: "nonsense", detail: {} },
    { type: "tool_used", detail: { tool: "hammer" } },
  ];
  assert.deepEqual(replay(forged, j), freshState());
  assert.equal(actionOf("predicted", { guesses: 7 }), null);
  assert.equal(act(freshState(), { type: "check_answered", id: "molecular", pick: "nope" }, j).did, false);
});

test("the teacher's points finish the score, out of ten", () => {
  const p = playJar(jarOf("Na2CO3"), SMART);
  const s = scoreOf(p.state, { points: 1.5, note: "", readAt: "", version: 1 });
  assert.equal(s.points, 9.5);
  assert.equal(s.total, 95);
  assert.deepEqual(s.areas.at(-1), { id: "proof", points: 1.5, max: 2 });
});

test("a saved attempt: read back safely, scored from its log, and never from what it claims", () => {
  const j = jarOf("NaHCO3", 2.5);
  const p = playJar(j, SMART);
  const payload = {
    attempt_id: "a", lab_id: "unlabeled-jar", lab_version: "1.0.0", student_id: "s", status: "handed_in", started_at: "2027-01-01", revision: 4,
    last_event_seq: p.events.length, events: p.events.map((e, i) => ({ seq: i + 1, at: "", ...e })), trials: [],
    answers: { who: "NaHCO3", run: "Na2CO3", by: "weigh", proof: "Because", score: 100 }, resume_state: { v: 1, guesses: { NaCl: { v: "z" } }, subs: ["sugar", 4] },
    unknown: { jar: "NaHCO3", powder_g: "2.50", base_g: 148.37 },
  };
  const saved = parseSavedInvestigation(payload);
  assert.deepEqual(saved.jar, j);
  assert.deepEqual(saved.drafts.subs, ["sugar"]);
  assert.deepEqual(saved.drafts.guesses, {});
  assert.equal(investigationScore(saved)!.points, 8);
  assert.equal(investigationScore({ ...saved, status: "in_progress" }), null);
  assert.equal(scoreToSign(saved, 1.25, "", 1), null);
  assert.equal(JSON.parse(scoreToSign(saved, 2, "Clear.", 1)!.text).total, 100);
  const read = parseSavedInvestigation({ ...payload, reading: { points: "1.0", note: "ok", read_at: "x", version: 2 } });
  assert.equal(investigationScore(read)!.total, 90);
  assert.throws(() => parseSavedInvestigation({ ...payload, lab_id: "density" }));
  assert.deepEqual(parseDrafts(null).masses, { before: "", after: "", lost: "" });
  assert.equal(parseCase({ proof: "x".repeat(5000) }).proof.length, 1200);
});

test("a drawn jar: the first needs the calculation, a redo is one not seen yet", () => {
  for (let i = 0; i < 40; i += 1) {
    assert.ok(["Na2CO3", "NaHCO3"].includes(drawJar().jar));
    assert.ok(!["Na2CO3", "NaCl"].includes(drawJar(["Na2CO3", "NaCl"]).jar));
  }
  assert.ok(drawJar(SUBSTANCES).jar);
  assert.equal(SUB.NaCl.molarMass, undefined);
});
