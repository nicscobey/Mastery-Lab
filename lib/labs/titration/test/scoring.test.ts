import assert from "node:assert/strict";
import { test } from "node:test";
import { endAttempt, logEvent, recordTrial, setAnswer, startAttempt, type AttemptRecord } from "../attempt";
import { SALTY_QUESTIONS } from "../salty-script";
import { ANSWER_IDS, acceptedAverages, parseQuantity, scoreAttempt, sigFigsOf, type AreaId, type Question } from "../scoring";

// Unknown 0.0960 M: 25.00 mL needs exactly 24.00 mL of 0.100 M NaOH.
const unknown = { concentrationM: 0.096, seed: 1 };
const EQ = 24.0;
const QUESTIONS: Question[] = [
  { id: "q1", text: "First?", choices: ["right", "wrong"], correct: 0 },
  { id: "q2", text: "Second?", choices: ["wrong", "right"], correct: 1 },
];

type Trial = { initial: number; final: number; flask?: number };
/** A guided attempt, done right unless told otherwise: titres 24.00, 24.05, 24.00 mL. */
function attempt(
  options: {
    trials?: Partial<Record<2 | 3 | 4, Trial | null>>;
    answers?: Partial<Record<keyof typeof ANSWER_IDS, string | null>>;
    questions?: Record<string, number>;
    events?: [string, Record<string, unknown>][];
    mode?: "guided" | "free_play";
  } = {},
): AttemptRecord {
  let r = startAttempt({ unknown, mode: options.mode ?? "guided", attemptId: "t" });
  for (const [type, detail] of options.events ?? []) r = logEvent(r, type, detail);
  r = recordTrial(r, { trial: 1, rough: true, initialReadingML: 0.4, finalReadingML: 25.1 });
  const trials: Record<2 | 3 | 4, Trial | null> = {
    2: { initial: 0, final: 24.0 },
    3: { initial: 0, final: 24.05 },
    4: { initial: 0, final: 24.0 },
    ...options.trials,
  };
  for (const n of [2, 3, 4] as const) {
    const t = trials[n];
    if (!t) continue;
    r = logEvent(recordTrial(r, { trial: n, initialReadingML: t.initial }), "record_reading", { trial: n, field: "initialReadingML", typedML: t.initial, readingML: t.initial, correct: true });
    r = logEvent(recordTrial(r, { trial: n, finalReadingML: t.final }), "record_reading", {
      trial: n,
      field: "finalReadingML",
      typedML: t.final,
      readingML: t.final,
      correct: true,
      flaskML: t.flask ?? t.final - t.initial,
      equivalenceML: EQ,
    });
  }
  const answers = { average: "24.02 mL", molesNaOH: "0.00240 mol", molesHCl: "0.00240 mol", concentration: "0.0960 M", ...options.answers };
  for (const [k, v] of Object.entries(answers)) r = setAnswer(r, ANSWER_IDS[k as keyof typeof ANSWER_IDS], v ?? null);
  for (const [id, choice] of Object.entries(options.questions ?? { q1: 0, q2: 1 })) r = setAnswer(r, id, choice);
  return r;
}
const score = (r: AttemptRecord) => {
  const s = scoreAttempt(r, QUESTIONS);
  assert.ok(s);
  return s;
};
const areaOf = (r: AttemptRecord, id: AreaId) => score(r).areas.find((a) => a.id === id)!;
const reasons = (r: AttemptRecord, id: AreaId) => areaOf(r, id).lost.map((l) => `${l.why} (−${l.points})`);

test("scoring: a careful guided attempt scores 100, by area", () => {
  const s = score(attempt());
  assert.equal(s.total, 100);
  assert.deepEqual(
    s.areas.map((a) => [a.id, a.points, a.outOf]),
    [
      ["technique", 15, 15],
      ["readings", 30, 30],
      ["results", 30, 30],
      ["calculations", 25, 25],
    ],
  );
  assert.ok(s.areas.every((a) => a.lost.length === 0));
});

test("scoring: free play gets no score", () => {
  assert.equal(scoreAttempt(attempt({ mode: "free_play" }), QUESTIONS), null);
});

test("scoring: technique: Salty's first correction is free, a repeat costs the check's 3 points", () => {
  const goggles: [string, Record<string, unknown>] = ["salty_reaction", { id: "no-goggles" }];
  assert.equal(areaOf(attempt({ events: [goggles] }), "technique").points, 15);
  const twice = attempt({ events: [goggles, goggles, goggles] });
  assert.equal(areaOf(twice, "technique").points, 12, "3 points once, however many repeats");
  assert.match(reasons(twice, "technique")[0], /without goggles again/);

  // Each kind counts on its own: one of each is all free.
  const once: [string, Record<string, unknown>][] = [
    ["salty_reaction", { id: "no-goggles" }],
    ["action_refused", { reason: "fill_stopcock_open" }],
    ["reading_rejected", { reason: "off_scale", trial: 1, field: "initialReadingML" }],
    ["action_refused", { reason: "indicator_no_sample" }],
    ["salty_reaction", { id: "keep-swirling-1" }],
  ];
  assert.equal(areaOf(attempt({ events: once }), "technique").points, 15);
  // Every one repeated: all 15 gone, and no lower.
  assert.equal(areaOf(attempt({ events: [...once, ...once] }), "technique").points, 0);
  // Swirl reminders in different trials are the same kind of mistake.
  assert.equal(areaOf(attempt({ events: [["salty_reaction", { id: "keep-swirling-1" }], ["salty_reaction", { id: "keep-swirling-3" }]] }), "technique").points, 12);
  // Other reactions (say, "slow down") aren't technique checks.
  assert.equal(areaOf(attempt({ events: [["salty_reaction", { id: "stream-near-end" }], ["salty_reaction", { id: "stream-near-end" }]] }), "technique").points, 15);
});

test("scoring: readings: the first misread of the attempt is free, then −2 a try from that reading", () => {
  const miss = (trial: number, field: string, typedML = 23.5): [string, Record<string, unknown>] => ["reading_rejected", { reason: "misread", trial, field, typedML }];
  // The free one was in the rough trial; the next, in trial 1's final reading, costs 2.
  const r = attempt({ events: [miss(1, "initialReadingML"), miss(2, "finalReadingML")] });
  assert.equal(areaOf(r, "readings").points, 28);
  assert.deepEqual(reasons(r, "readings"), ["You wrote 23.50 mL for the trial 1 final reading. Reading the bottom of the meniscus at eye level gives 24.00 mL. (−2)"]);
  // A reading can't go below 0 (3 charged tries would be 6).
  const many = attempt({ events: [miss(3, "initialReadingML"), miss(3, "initialReadingML"), miss(3, "initialReadingML"), miss(3, "initialReadingML")] });
  assert.equal(areaOf(many, "readings").points, 25);
  // Off-scale tries are a technique check, not a misread.
  assert.equal(areaOf(attempt({ events: [["reading_rejected", { reason: "off_scale", trial: 1, field: "initialReadingML" }], miss(2, "initialReadingML")] }), "readings").points, 30);
  // A reading never recorded: its 5 points.
  const missing = attempt({ trials: { 4: null } });
  assert.equal(areaOf(missing, "readings").points, 20);
});

// Rejected readings in a guided run, logged exactly as the lab logs them
// (prototype.tsx onRecord): each rejected try, then the accepted reading.
function labRun(steps: ({ reject: [trial: number, field: "initialReadingML" | "finalReadingML", typedML: number] } | { jump: string })[]): AttemptRecord {
  let r = startAttempt({ unknown, mode: "guided", attemptId: "lab" });
  const record = (trial: number, field: "initialReadingML" | "finalReadingML", value: number) =>
    logEvent(recordTrial(r, { trial, rough: trial === 1, [field]: value }), "record_reading", {
      trial,
      field,
      typedML: value,
      readingML: value,
      buretteFilled: true,
      correct: true,
      ...(field === "finalReadingML" ? { flaskML: EQ, equivalenceML: EQ } : {}),
    });
  for (const step of steps) {
    if ("jump" in step) {
      // The test panel's jump: the readings as a careful student's, the log kept.
      r = logEvent({ ...r, trials: [1, 2, 3, 4].map((trial) => ({ trial, rough: trial === 1, indicator: null, initialReadingML: 0, finalReadingML: EQ })) }, "test_jump", { step: step.jump });
      continue;
    }
    const [trial, field, typedML] = step.reject;
    const truth = field === "initialReadingML" ? 0 : EQ;
    r = logEvent(r, "reading_rejected", { trial, field, typedML, readingML: truth, buretteFilled: true, reason: "misread" });
  }
  for (const trial of [1, 2, 3, 4]) {
    if (r.trials.find((t) => t.trial === trial)?.finalReadingML != null) continue;
    r = record(trial, "initialReadingML", 0);
    r = record(trial, "finalReadingML", EQ);
  }
  r = setAnswer(r, ANSWER_IDS.average, "24.00 mL");
  r = setAnswer(r, ANSWER_IDS.molesNaOH, "0.00240 mol");
  r = setAnswer(r, ANSWER_IDS.molesHCl, "0.00240 mol");
  r = setAnswer(r, ANSWER_IDS.concentration, "0.0960 M");
  return endAttempt(setAnswer(setAnswer(r, "q1", 0), "q2", 1));
}

test("scoring: normal play: repeated rejections cost 2 points each after the attempt's first", () => {
  // Three rejected tries on trial 3's final reading (record trial 4), and no other: the first is free, the next two cost 2 each.
  const three = labRun([{ reject: [4, "finalReadingML", 23.5] }, { reject: [4, "finalReadingML", 23.0] }, { reject: [4, "finalReadingML", 24.5] }]);
  assert.equal(areaOf(three, "readings").points, 26);
  assert.deepEqual(reasons(three, "readings"), [
    "You wrote 23.00 mL, then 24.50 mL for the trial 3 final reading. Reading the bottom of the meniscus at eye level gives 24.00 mL. (−4)",
  ]);
  assert.equal(score(three).total, 96);
  // Spread over readings: the free one is the attempt's first, wherever it was.
  const spread = labRun([{ reject: [2, "initialReadingML", 0.5] }, { reject: [3, "finalReadingML", 23.5] }, { reject: [4, "finalReadingML", 23.5] }]);
  assert.equal(areaOf(spread, "readings").points, 26);
  assert.deepEqual(
    areaOf(spread, "readings").lost.map((l) => l.points),
    [2, 2],
  );
  // Four charged tries on one reading: that reading's 5 points, no more.
  const many = labRun(Array.from({ length: 5 }, () => ({ reject: [4, "finalReadingML", 23.5] as [number, "finalReadingML", number] })));
  assert.equal(areaOf(many, "readings").points, 25);
});

test("scoring: a test-panel jump keeps the log, so rejections before it still cost points", () => {
  const r = labRun([{ reject: [4, "finalReadingML", 23.5] }, { reject: [4, "finalReadingML", 23.0] }, { reject: [4, "finalReadingML", 24.5] }, { jump: "wrap-up" }]);
  assert.ok(r.events.some((e) => e.type === "test_jump"));
  assert.equal(r.events.filter((e) => e.type === "reading_rejected").length, 3);
  assert.equal(areaOf(r, "readings").points, 26);
});

test("scoring: endpoint: −4 for each accurate trial more than 0.10 mL past equivalence", () => {
  const r = attempt({ trials: { 2: { initial: 0, final: 24.35 } } });
  assert.deepEqual(reasons(r, "results").filter((w) => w.startsWith("Overshot")), ["Overshot the endpoint in trial 1 by 0.35 mL (−4)"]);
  // Exactly 2 drops past is fine.
  assert.equal(areaOf(attempt({ trials: { 2: { initial: 0, final: 24.1 } } }), "results").points, 30);
  // The flask as the final reading went in counts, not a reading a drop off.
  assert.equal(areaOf(attempt({ trials: { 2: { initial: 0, final: 24.15, flask: 24.05 } } }), "results").lost.length, 0);
  // All three overshoot: the endpoint's 10 points are gone, no more (precision and accuracy still count).
  const all = attempt({
    trials: { 2: { initial: 0, final: 24.5 }, 3: { initial: 0, final: 24.5 }, 4: { initial: 0, final: 24.55 } },
    answers: { average: "24.52 mL", molesNaOH: "0.00245 mol", molesHCl: "0.00245 mol", concentration: "0.0980 M" },
  });
  assert.equal(areaOf(all, "results").points, 20);
});

test("scoring: precision: best two accurate titres within 0.10 mL = 10, within 0.20 = 5, otherwise 0", () => {
  const titres = (a: number, b: number, c: number) => ({ 2: { initial: 0, final: a, flask: EQ }, 3: { initial: 0, final: b, flask: EQ }, 4: { initial: 0, final: c, flask: EQ } });
  const precision = (r: AttemptRecord) => 10 - areaOf(r, "results").lost.filter((l) => l.why.includes("closest")).reduce((n, l) => n + l.points, 0);
  assert.equal(precision(attempt({ trials: titres(24.0, 24.3, 24.1) })), 10);
  assert.equal(precision(attempt({ trials: titres(24.0, 24.15, 24.5) })), 5);
  assert.equal(precision(attempt({ trials: titres(24.0, 24.25, 24.6) })), 0);
  assert.match(reasons(attempt({ trials: titres(24.0, 24.25, 24.6) }), "results").join(), /closest titres differ by 0\.25 mL/);
});

test("scoring: accuracy: the student's concentration within 5% = 10, within 10% = 5", () => {
  const accuracy = (c: string) => {
    const r = attempt({ answers: { concentration: c } });
    return 10 - areaOf(r, "results").lost.filter((l) => l.why.includes("true")).reduce((n, l) => n + l.points, 0);
  };
  assert.equal(accuracy("0.0960 M"), 10);
  assert.equal(accuracy("0.0995 M"), 10); // 3.6%
  assert.equal(accuracy("0.102 M"), 5); // 6.3%
  assert.equal(accuracy("0.110 M"), 0);
  assert.match(reasons(attempt({ answers: { concentration: "0.102 M" } }), "results")[0], /^Your concentration, 0\.102 M, is 6\.\d% from the true value \(0\.096 M\)\. \(−5\)$/);
});

test("scoring: accuracy never says more than 100%, and always gives the student's unit", () => {
  // Forgot to change mL to L: 1000 times too big.
  assert.deepEqual(reasons(attempt({ answers: { molesNaOH: "2.40 mol", molesHCl: "2.40 mol", concentration: "96.0 M" } }), "results"), [
    "Your concentration, 96.0 M, is far from the true value (0.096 M). (−10)",
  ]);
  // Exactly 100% off is still a percentage; just past it isn't.
  assert.match(reasons(attempt({ answers: { concentration: "0.192 M" } }), "results")[0], /is 100\.0% from the true value/);
  assert.match(reasons(attempt({ answers: { concentration: "0.193 M" } }), "results")[0], /is far from the true value \(0\.096 M\)/);
  // No unit written: it was marked as M, so M is shown.
  assert.match(reasons(attempt({ answers: { concentration: "0.110" } }), "results")[0], /^Your concentration, 0\.110 M, is 14\.6% from/);
  // A unit written: shown as written.
  assert.match(reasons(attempt({ answers: { concentration: "0.110 mol/L" } }), "results")[0], /^Your concentration, 0\.110 mol\/L, is/);
});

test("scoring: calculations are checked against the student's own numbers, so a slip costs once", () => {
  // Average wrong; every later step follows from it correctly.
  const r = attempt({ answers: { average: "24.50 mL", molesNaOH: "0.00245 mol", molesHCl: "0.00245 mol", concentration: "0.0980 M" } });
  const calc = areaOf(r, "calculations");
  assert.equal(calc.points, 21);
  assert.equal(calc.lost.length, 1);
  assert.equal(calc.lost[0].why, "You wrote 24.50 mL. Average titre = mean of your accurate titres that agree within 0.10 mL = 24.02 mL.");
  // Moles of NaOH wrong (forgot to change mL to L): the rest still follow from it.
  const liters = attempt({ answers: { molesNaOH: "2.40 mol", molesHCl: "2.40 mol", concentration: "96.0 M" } });
  assert.deepEqual(areaOf(liters, "calculations").lost, [
    { why: "You wrote 2.40 mol. Moles of NaOH = 0.100 M × average titre in liters = 0.00240 mol.", points: 4 },
  ]);
  // Averaging only the two that agree is right too.
  const pair = attempt({
    trials: { 2: { initial: 0, final: 24.0 }, 3: { initial: 0, final: 24.3, flask: EQ }, 4: { initial: 0, final: 24.05 } },
    answers: { average: "24.03 mL", molesNaOH: "0.00240 mol", molesHCl: "0.00240 mol", concentration: "0.0961 M" },
  });
  assert.equal(areaOf(pair, "calculations").points, 25);
  // A missing answer: one line, its 4 points and its sig-fig point.
  assert.equal(areaOf(attempt({ answers: { molesHCl: null } }), "calculations").points, 20);
});

test("scoring: sig figs and units: a point for each answer with both right", () => {
  const sf = (answers: NonNullable<Parameters<typeof attempt>[0]>["answers"]) => reasons(attempt({ answers }), "calculations");
  assert.deepEqual(sf({ molesNaOH: "2.40 × 10^-3 mol", molesHCl: "2.40 mmol", concentration: "0.0960 mol/L" }), []);
  assert.deepEqual(sf({ average: "0.02402 L", concentration: "0.0960 mol dm⁻³" }), []);
  assert.deepEqual(sf({ concentration: "0.0960" }), ["You wrote 0.0960. Concentration of HCl, with its unit = 0.0960 M. (−1)"]);
  assert.deepEqual(sf({ molesNaOH: "0.002402 mol" }), ["You wrote 0.002402 mol. Moles of NaOH to 3 significant figures, like 0.100 M = 0.00240 mol. (−1)"]);
  assert.deepEqual(sf({ molesHCl: "0.0024" }), ["You wrote 0.0024. Moles of HCl to 3 significant figures, like 0.100 M, with its unit = 0.00240 mol. (−1)"]);
  // (24.0 is also too far from 24.02 to be right, which costs separately.)
  // The sig-figs line rewrites the student's own value (24.00), not the right answer (24.02, on its own line).
  assert.ok(sf({ average: "24.0 mL" }).includes("You wrote 24.0 mL. Average titre to 0.01 mL, like the readings = 24.00 mL. (−1)"));
  assert.deepEqual(sf({ concentration: "0.0960 g" }), ["You wrote 0.0960 g. Concentration of HCl, with its unit = 0.0960 M. (−1)"]);
});

test("scoring: Salty's questions split 5 points evenly", () => {
  assert.equal(areaOf(attempt({ questions: { q1: 1, q2: 1 } }), "calculations").points, 22.5);
  assert.match(reasons(attempt({ questions: { q1: 1, q2: 1 } }), "calculations")[0], /you chose "wrong"; the answer is "right"/);
  assert.equal(areaOf(attempt({ questions: {} }), "calculations").points, 20);
  assert.equal(score(attempt({ questions: { q1: 1, q2: 1 } })).total, 97.5);
});

test("scoring: Salty's real questions have a right answer among their choices", () => {
  assert.ok(SALTY_QUESTIONS.length > 0);
  for (const q of SALTY_QUESTIONS) assert.ok(q.correct >= 0 && q.correct < q.choices.length, q.id);
  assert.equal(new Set(SALTY_QUESTIONS.map((q) => q.id)).size, SALTY_QUESTIONS.length);
});

test("scoring: no area goes below 0", () => {
  const r = attempt({ trials: { 2: null, 3: null, 4: null }, answers: { average: null, molesNaOH: null, molesHCl: null, concentration: null }, questions: {} });
  const s = score(r);
  assert.ok(s.areas.every((a) => a.points >= 0));
  assert.equal(s.total, 15, "only technique is left");
});

test("parseQuantity: numbers, scientific notation and units", () => {
  assert.deepEqual(parseQuantity("24.35 mL", "volume"), { value: 24.35, unit: "mL", typedUnit: "mL", sigFigs: 4, lastPlace: 0.01 });
  assert.equal(parseQuantity("0.02435 L", "volume")?.value, 24.35);
  const sci = parseQuantity("2.44×10⁻³ mol", "amount");
  assert.ok(sci && Math.abs(sci.value - 0.00244) < 1e-12 && sci.sigFigs === 3);
  assert.equal(parseQuantity("2.44e-3mol", "amount")?.sigFigs, 3);
  assert.equal(parseQuantity("0.0975M", "concentration")?.unit, "M");
  assert.equal(parseQuantity("0.0975 mL", "concentration")?.unit, null);
  assert.equal(parseQuantity("M", "concentration"), null);
  assert.equal(parseQuantity("", "volume"), null);
});

test("sigFigsOf", () => {
  assert.deepEqual(["24.35", "0.00244", "0.100", ".0975", "2400", "100.", "0"].map(sigFigsOf), [4, 3, 3, 3, 2, 3, 0]);
});

test("acceptedAverages: the ones that agree within 0.10 mL", () => {
  const close = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-9);
  assert.ok(close(acceptedAverages([24.0, 24.05, 24.1]), [24.05]));
  assert.ok(close(acceptedAverages([24.0, 24.05, 24.4]), [24.025]));
  assert.ok(close(acceptedAverages([24.0, 24.3, 24.7]), [24.333333333333332, 24.15]));
});

test("scoring: each lost calculation line says what was written, the method and the correct value", () => {
  // The rubric's own example: moles of NaOH written as a concentration.
  const example = attempt({ answers: { molesNaOH: "0.100 M" } });
  // (Their average was right, so there's no "would also have counted".)
  assert.equal(areaOf(example, "calculations").lost[0].why, "You wrote 0.100 M. Moles of NaOH = 0.100 M × average titre in liters = 0.00240 mol.");
  // Carry-forward: marked from an earlier wrong answer, the line still gives the correct value, and what would also have counted.
  const carried = attempt({ answers: { molesNaOH: "2.40 mol", molesHCl: "0.00500 mol", concentration: "0.150 M" } });
  assert.deepEqual(
    areaOf(carried, "calculations").lost.filter((l) => l.points === 4).map((l) => l.why),
    [
      "You wrote 2.40 mol. Moles of NaOH = 0.100 M × average titre in liters = 0.00240 mol.",
      "You wrote 0.00500 mol. Moles of HCl = moles of NaOH (they react 1 : 1) = 0.00240 mol (using your earlier answer, 2.40 mol would also have counted).",
      "You wrote 0.150 M. Concentration of HCl = moles of HCl ÷ 0.02500 L = 0.0960 M (using your earlier answer, 0.200 M would also have counted).",
    ],
  );
  // Blank, or not a number: one line for the answer and its sig figs (5 points).
  assert.deepEqual(areaOf(attempt({ answers: { molesHCl: null } }), "calculations").lost, [
    { why: "You left it blank. Moles of HCl = moles of NaOH (they react 1 : 1) = 0.00240 mol.", points: 5 },
  ]);
  assert.deepEqual(areaOf(attempt({ answers: { molesHCl: "same as NaOH" } }), "calculations").lost, [
    { why: 'You wrote "same as NaOH", which isn\'t a number. Moles of HCl = moles of NaOH (they react 1 : 1) = 0.00240 mol.', points: 5 },
  ]);
});

test("scoring: a trial whose final reading isn't past its initial one has no titre (older records)", () => {
  const r = attempt({ trials: { 2: { initial: 24.0, final: 0.1 } } });
  assert.ok(reasons(r, "results").includes("No endpoint for trial 1: it wasn't finished (−4)"));
  assert.equal(reasons(r, "results").filter((w) => w.startsWith("Precision")).length, 0, "the other two still agree");
});
