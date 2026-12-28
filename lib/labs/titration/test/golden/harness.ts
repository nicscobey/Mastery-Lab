import { goldenRun } from "@/lib/labs/core/golden";
import type { ModelEvent } from "@/lib/labs/core/model";
import { endAttempt, logEvent, setAnswer, startAttempt, trialVolumeML, type AnswerValue, type AttemptRecord } from "../../attempt";
import { ANALYTE_VOLUME_ML, DROP_ML, TITRANT_CONCENTRATION_M } from "../../constants";
import { advance, currentLine, observe, startGuide, type GuideState, type View } from "../../guide";
import { answerChecks, initialBench, readingOf, snapshotOf, titrationModel, type Action, type Bench, type Mode, type RefusalReason } from "../../model";
import { SALTY_QUESTIONS, SALTY_SCRIPT } from "../../salty-script";
import { ANSWER_IDS, acceptedAverages, accurateTitres, scoreAttempt, type Score } from "../../scoring";

// Titration's golden runs (docs/labs/lab-framework.md §13): a student
// replayed through the pure model (lib/labs/titration/model.ts) and, in
// guided mode, the real Salty guide, logging what the lab logs, then scored
// by the same module the server uses.

const clock = () => new Date("2026-12-12T12:00:00.000Z");

export type Titration = ReturnType<typeof titration>;

/** A titration run: the model, the guide (guided), the view, and the attempt record. */
export function titration(mode: Mode, unknownM: number) {
  const equivalenceML = (unknownM * ANALYTE_VOLUME_ML) / TITRANT_CONCENTRATION_M;
  let view: View = "overview";
  let guide: GuideState = startGuide();
  let logged = 0;
  const reactions = (): ModelEvent[] => {
    const fresh = guide.fired.slice(logged);
    logged = guide.fired.length;
    return fresh.map((id) => ({ type: "salty_reaction", detail: { id } }));
  };
  /** Salty sees each change (guided), as the page's guide store does; his reactions are logged after it. */
  const watch = (before: Bench, now: Bench, beforeView: View = view): ModelEvent[] => {
    if (mode !== "guided") return [];
    guide = observe(SALTY_SCRIPT, guide, snapshotOf(now, view), snapshotOf(before, beforeView));
    return reactions();
  };
  const run = goldenRun(titrationModel, initialBench(mode, equivalenceML, SALTY_SCRIPT.steps[0].id), { after: (before, now) => watch(before, now) });
  /** The guided step the page would pass the model. */
  const syncStep = () => run.adjust((b) => ({ ...b, stepId: mode === "guided" ? SALTY_SCRIPT.steps[guide.step]?.id : undefined }));

  const t = {
    mode,
    equivalenceML,
    unknownM,
    run,
    get bench() {
      return run.state;
    },
    get guide() {
      return guide;
    },
    get view() {
      return view;
    },
    get stepId() {
      return SALTY_SCRIPT.steps[guide.step]?.id;
    },
    act(a: Action): RefusalReason | null {
      syncStep();
      return run.act(a);
    },
    must(a: Action) {
      syncStep();
      run.must(a);
    },
    wait(seconds: number, until?: (b: Bench) => boolean) {
      syncStep();
      run.wait(seconds, {}, until);
    },
    look(v: View) {
      const before = view;
      view = v;
      const extra = watch(run.state, run.state, before);
      run.events.push(...extra);
    },
    /** Salty's next line (the student presses Next). */
    next() {
      guide = advance(SALTY_SCRIPT, guide, snapshotOf(run.state, view));
      run.events.push(...reactions());
    },
    /** Types the burette's reading (or `typed`) into the selected cell. */
    record(typed = readingOf(run.state)) {
      return t.act({ type: "record", typedML: Math.round(typed * 100) / 100 });
    },
    /** Opens the stopcock to `open` and waits (swirling, if asked) until `until`, then closes it. */
    runOut(open: number, until: (b: Bench) => boolean, limit = 600) {
      t.must({ type: "stopcock", open });
      t.wait(limit, until);
      t.must({ type: "stopcock", open: 0 });
    },
    /** To the endpoint the careful way: a stream to within 1 mL, then slow drops, swirling throughout. */
    titrate(extraDrops = 0) {
      t.must({ type: "swirl", on: true });
      t.must({ type: "stopcock", open: 1 });
      t.wait(600, (b) => b.landedDrops * DROP_ML >= equivalenceML - 1);
      t.must({ type: "stopcock", open: 0.06 });
      // The first drop past equivalence is the first pink one.
      const target = Math.floor(equivalenceML / DROP_ML + 1e-9) + 1 + extraDrops;
      t.wait(600, (b) => b.landedDrops >= target);
      t.must({ type: "stopcock", open: 0 });
      if (run.state.swirling) t.must({ type: "swirl", on: false });
    },
  };
  return t;
}

/** Hooks for mistakes: called on reaching a step (by id), before the student does its task. Return true if the hook did the task itself. */
export type Mistakes = Record<string, (t: Titration) => boolean | void>;

/**
 * A student who follows Salty: Next through each line, then the step's
 * task, done right (unless a mistake hook says otherwise), to the end.
 */
export function followSalty(t: Titration, mistakes: Mistakes = {}) {
  for (let i = 0; i < 3000 && t.guide.phase !== "end"; i += 1) {
    if (currentLine(SALTY_SCRIPT, t.guide)) {
      t.next();
      continue;
    }
    if (t.guide.fixing) {
      fix(t, t.guide.fixing.id);
      continue;
    }
    const id = t.stepId!;
    if (mistakes[id]?.(t) === true) continue;
    doTask(t, id);
  }
  if (t.guide.phase !== "end") throw new Error(`Golden run: stuck at step ${t.stepId}`);
}

function fix(t: Titration, id: string) {
  if (id.startsWith("stop-swirling-")) t.must({ type: "swirl", on: false });
  else if (id.startsWith("keep-swirling-")) t.must({ type: "swirl", on: true });
  else if (id === "no-goggles") t.must({ type: "goggles" });
  else if (id === "no-indicator") {
    t.must({ type: "stopcock", open: 0 });
    t.must({ type: "indicator", id: "phenolphthalein" });
  } else throw new Error(`Golden run: no fix for ${id}`);
}

function doTask(t: Titration, id: string) {
  const [kind] = id.split("-");
  switch (kind) {
    case "goggles":
      return t.must({ type: "goggles" });
    case "tour":
    case "look":
    case "lookfinal":
      return t.look("burette");
    case "fill":
      return t.must({ type: "fill", aboveDrops: -10 });
    case "drain":
      // Fast drops into the waste beaker until the meniscus is on the scale.
      return t.runOut(0.2, (b) => readingOf(b) >= 0.3);
    case "initial":
    case "final": {
      t.look("monitor");
      const no = t.record();
      if (no) throw new Error(`Golden run: reading refused (${no}) at ${id}`);
      return;
    }
    case "sample":
      return t.must({ type: "pipette" });
    case "indicator":
      return t.must({ type: "indicator", id: "phenolphthalein" });
    case "titrate":
      return t.titrate();
    case "calculate":
      return t.must({ type: "calculate" });
    case "fresh":
      return t.must({ type: "new_trial" });
    default:
      throw new Error(`Golden run: no task for step ${id}`);
  }
}

/** The calculations worked from the run's own titres, written as the answers should be. */
export function rightAnswers(record: AttemptRecord): Record<string, string> {
  const titres = accurateTitres(record).filter((x): x is number => x !== null);
  const average = Math.round(acceptedAverages(titres)[0] * 100) / 100;
  const moles = Number(((TITRANT_CONCENTRATION_M * average) / 1000).toPrecision(3));
  return {
    [ANSWER_IDS.average]: `${average.toFixed(2)} mL`,
    [ANSWER_IDS.molesNaOH]: `${moles.toPrecision(3)} mol`,
    [ANSWER_IDS.molesHCl]: `${moles.toPrecision(3)} mol`,
    [ANSWER_IDS.concentration]: `${(moles / (ANALYTE_VOLUME_ML / 1000)).toPrecision(3)} M`,
  };
}

/** The questions answered right. */
export const rightChoices = (): Record<string, number> => Object.fromEntries(SALTY_QUESTIONS.map((q) => [q.id, q.correct]));

/** The attempt record as the page builds it: every event in order, the results table, the answers. */
export function recordOf(t: Titration, answers: Record<string, AnswerValue> = {}): AttemptRecord {
  let r = startAttempt({ unknown: { concentrationM: t.unknownM, seed: 0 }, mode: t.mode, attemptId: "golden", clock });
  for (const e of t.run.events) r = logEvent(r, e.type, e.detail, clock);
  r = { ...r, trials: t.bench.trials };
  return Object.entries(answers).reduce((x, [id, v]) => setAnswer(x, id, v), r);
}

/** Check my answers (the results sheet), then hand in, as the page does. Returns the ended record and its score. */
export function handIn(t: Titration, answers: Record<string, AnswerValue>, checks = 1): { record: AttemptRecord; score: Score | null } {
  let r = recordOf(t);
  for (let i = 0; i < checks; i += 1) for (const e of answerChecks(r, answers)) r = logEvent(r, e.type, e.detail, clock);
  r = Object.entries(answers).reduce((x, [id, v]) => setAnswer(x, id, v), logEvent(r, "hand_in", {}, clock));
  const ended = endAttempt(r, clock);
  return { record: ended, score: scoreAttempt(ended, SALTY_QUESTIONS) };
}

export { trialVolumeML };
