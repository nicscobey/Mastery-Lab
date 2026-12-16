import { trialVolumeML, type AnswerValue, type AttemptRecord, type TrialData } from "./attempt";
import { ANALYTE_VOLUME_ML, BURETTE_CAPACITY_ML, DROP_ML } from "./constants";
import { flowRate } from "./flow";
import type { LabSnapshot, View } from "./guide";
import type { IndicatorId } from "./indicators";
import { DRAIN_LIMIT_ML, stopcockReply } from "./salty-script";
import { ANSWER_IDS, CALCULATION_IDS, checkAnswer, checkState } from "./scoring";
import type { LabModel, ModelEvent, Refused } from "@/lib/labs/core/model";
import { judgeReading, type ReadingVerdict } from "@/lib/labs/core/sim/instrument";
import { deliver, fillToMark, pour, putOnGoggles, squeezeDropper } from "@/lib/labs/core/verbs";
import { BURETTE_SCALE } from "./burette";

// The titration lab as a pure model (docs/labs/lab-framework.md §7): what
// each action does to the bench, the reason it's refused, and what goes in
// the attempt's event log. No React, no timers, no 3D. The 3D page
// (app/ui/labs/titration/titration-lab.tsx) asks `check` when the student acts, plays
// the motion, and commits `perform`'s patch at the motion's commit mark;
// golden runs (test/golden/) call `apply` and `tick` with no page at all.
//
// The event names and details are exactly what the lab has always logged:
// saved and signed attempts hold them, and scoring.ts reads them.

export type Mode = "guided" | "free_play";
/** The results-table cell to type in next. */
export type Cell = { column: number; field: "initialReadingML" | "finalReadingML" };

export type Bench = {
  mode: Mode;
  /** The guided step Salty is on (by id), if any. Guided rules depend on it; free play ignores it. */
  stepId: string | undefined;
  /** NaOH needed to reach equivalence for this unknown, mL. */
  equivalenceML: number;
  goggles: boolean;
  /** The burette's reading just after filling, in drops (negative: above 0.00); null while it's empty. */
  fillDrops: number | null;
  /** Drops run out of the burette since it was filled. */
  dispensedDrops: number;
  /** Drops in the flask (since its sample went in), and in the waste beaker. */
  landedDrops: number;
  wasteDrops: number;
  sampleIn: boolean;
  indicator: IndicatorId | null;
  /** How far open the stopcock is: 0 closed … 1 fully open. */
  stopcock: number;
  swirling: boolean;
  /** The results table (trial 1 = Rough, 2–4 = trials 1–3). */
  trials: TrialData[];
  /** Trials whose titre has been calculated. */
  calculated: number[];
  selected: Cell | null;
  /** Part of a drop already run out by `tick` (golden runs; the 3D page counts its own drops). */
  flowCarry: number;
};

export type Action =
  | { type: "goggles" }
  | { type: "indicator"; id: IndicatorId }
  /** Pour NaOH in to `aboveDrops` above the 0.00 line (negative; the page picks it at random). */
  | { type: "fill"; aboveDrops: number }
  | { type: "pipette" }
  | { type: "new_trial" }
  /** Start an unfinished trial over (after New trial or the NaOH bottle asked to). */
  | { type: "restart_trial"; trial: number }
  | { type: "stopcock"; open: number }
  | { type: "swirl"; on: boolean }
  /** Type a reading into the selected cell. */
  | { type: "record"; typedML: number }
  | { type: "calculate" }
  /** Drops leaving the burette, and drops landing (in the flask once the sample is in, otherwise the waste beaker). */
  | { type: "flow"; dispensed: number; landed: number };

export type RefusalReason =
  | "wrong_indicator"
  | "indicator_no_sample"
  | "indicator_already_in"
  /** New trial, or the NaOH bottle, in the middle of a trial: the page asks whether to start it over (`trial`). */
  | "trial_open"
  | "already_filled"
  | "fill_stopcock_open"
  | "sample_already_in"
  | "acid_too_early"
  | "new_trial_not_yet"
  | "burette_empty"
  | "stopcock_not_now"
  | "nothing_to_swirl"
  | "no_cell"
  | "off_scale"
  | "misread"
  | "out_of_order"
  | "titre_not_positive"
  | "calculate_not_yet";
export type Refusal = Refused<RefusalReason> & { trial?: number };

export type Done = { patch: Partial<Bench>; events: ModelEvent[] };

/** What a flow of drops sets off: the stopcock closing, and why. */
export type FlowCheck = { close: false } | { close: true; why: "ran_out" | "drained_too_far"; events: ModelEvent[]; trial?: number | null };

const CAPACITY_DROPS = Math.round(BURETTE_CAPACITY_ML / DROP_ML);
const ev = (type: string, detail: Record<string, unknown> = {}): ModelEvent => ({ type, detail });
const refuse = (reason: RefusalReason, events: ModelEvent[] = [], extra: { trial?: number } = {}): Refusal => ({ refused: reason, events, ...extra });

// ---------------------------------------------------------------- reading the bench

/** The scale reading, mL (to the drop): where it was filled to, plus what's run out since. */
export const readingOf = (b: Bench) => (b.fillDrops === null ? 0 : Math.round((b.fillDrops + b.dispensedDrops) * DROP_ML * 100) / 100);
/** Drops left in the burette. */
export const remainingOf = (b: Bench) => (b.fillDrops === null ? 0 : CAPACITY_DROPS - b.fillDrops - b.dispensedDrops);
const guided = (b: Bench) => b.mode === "guided";

/**
 * The trial under way and not finished (no final reading yet), which New
 * trial would start over rather than leave behind. Guided: the trial of
 * the step Salty is on, once its flask is set up (before New trial in an
 * accurate trial's first step, the bench still holds the last trial).
 * Free play: a trial with an initial reading and no final one.
 */
export function openTrial(b: Bench): number | null {
  if (guided(b)) {
    const m = /^([a-z]+)-(\d+)$/.exec(b.stepId ?? "");
    if (!m || m[1] === "fresh" || !b.sampleIn) return null;
    const n = Number(m[2]);
    return b.trials.find((t) => t.trial === n)?.finalReadingML != null ? null : n;
  }
  return b.trials.find((t) => t.initialReadingML !== null && t.finalReadingML === null)?.trial ?? null;
}

/** What Salty sees of the bench (the view is the page's, not the model's). */
export function snapshotOf(b: Bench, view: View): LabSnapshot {
  return {
    view,
    goggles: b.goggles,
    indicator: b.indicator,
    stopcockOpen: b.stopcock > 0,
    buretteFilled: b.fillDrops !== null,
    sampleIn: b.sampleIn,
    swirling: b.swirling,
    landedML: b.landedDrops * DROP_ML,
    equivalenceML: b.equivalenceML,
    readingML: readingOf(b),
    buretteEmpty: b.fillDrops !== null && remainingOf(b) <= 0,
    trials: b.trials,
    calculated: b.calculated,
  };
}

/** The bench at the very start: an empty burette, an empty flask beside the stand. */
export function initialBench(mode: Mode, equivalenceML: number, stepId?: string): Bench {
  return {
    mode,
    stepId,
    equivalenceML,
    goggles: false,
    fillDrops: null,
    dispensedDrops: 0,
    landedDrops: 0,
    wasteDrops: 0,
    sampleIn: false,
    indicator: null,
    stopcock: 0,
    swirling: false,
    trials: [],
    calculated: [],
    selected: { column: 0, field: "initialReadingML" },
    flowCarry: 0,
  };
}

/** A stopcock setting as the page keeps it: 0 … 1, to a hundredth. */
export const clampOpen = (v: number) => Math.max(0, Math.min(1, Math.round(v * 100) / 100));

// ---------------------------------------------------------------- the rules

/** Why the action can't happen now, or null if it can. Some refusals are logged (scoring.ts counts them). */
export function check(b: Bench, a: Action): Refusal | null {
  switch (a.type) {
    case "goggles":
    case "flow":
    case "restart_trial":
      return null;
    case "indicator":
      if (guided(b) && a.id !== "phenolphthalein") return refuse("wrong_indicator");
      switch (squeezeDropper({ hasSample: b.sampleIn, alreadyAdded: b.indicator !== null })) {
        // A technique check: indicator goes in after the sample.
        case "target_empty":
          return refuse("indicator_no_sample", [ev("action_refused", { reason: "indicator_no_sample" })]);
        case "already_added":
          return refuse("indicator_already_in");
      }
      return null;
    case "fill": {
      // Mid-trial, a refill means starting the trial over (or its initial reading would no longer hold).
      const open = b.fillDrops !== null ? openTrial(b) : null;
      if (open !== null) return refuse("trial_open", [], { trial: open });
      // Run dry between trials (free play), it's filled again, as from empty.
      switch (pour({ full: b.fillDrops !== null && remainingOf(b) > 0, outletOpen: b.stopcock > 0 })) {
        case "already_full":
          return refuse("already_filled");
        // A technique check: the stopcock is closed while filling.
        case "outlet_open":
          return refuse("fill_stopcock_open", [ev("action_refused", { reason: "fill_stopcock_open" })]);
      }
      return null;
    }
    case "pipette": {
      if (deliver({ hasSample: b.sampleIn })) return refuse("sample_already_in");
      // Guided rough trial: the acid goes in last (burette filled, on the scale, starting reading recorded), so nothing run out lands in it.
      const initialIn = b.trials.some((t) => t.trial === 1 && t.initialReadingML !== null);
      if (guided(b) && (b.fillDrops === null || readingOf(b) < 0 || !initialIn)) return refuse("acid_too_early");
      return null;
    }
    case "new_trial": {
      // Guided: the rough trial is set up by hand first.
      if (guided(b) && !b.sampleIn) return refuse("new_trial_not_yet");
      const open = openTrial(b);
      return open !== null ? refuse("trial_open", [], { trial: open }) : null;
    }
    case "stopcock":
      if (a.open > 0 && b.stopcock === 0 && b.fillDrops === null) return refuse("burette_empty");
      // Guided: the stopcock opens only to bring the meniscus onto the scale, and to titrate.
      if (guided(b) && a.open > 0 && b.stopcock === 0 && stopcockReply(b.stepId, 0) !== null) {
        return refuse("stopcock_not_now", [ev("stopcock_refused", { step: b.stepId })]);
      }
      return null;
    case "swirl":
      return a.on && !b.sampleIn ? refuse("nothing_to_swirl") : null;
    case "record": {
      if (!b.selected) return refuse("no_cell");
      const detail = readingDetail(b, b.selected, a.typedML);
      if (guided(b)) {
        // Guided: one more than a drop off (or off the scale) isn't recorded; Salty asks the student to look again.
        const verdict: ReadingVerdict = b.fillDrops === null ? { accepted: false, reason: "off_scale" } : judgeReading(BURETTE_SCALE, a.typedML, detail.readingML);
        if (!verdict.accepted) {
          const reason = verdict.reason;
          return refuse(reason, [ev("reading_rejected", { ...detail, reason })]);
        }
      }
      // A final reading must be past the initial one (and an initial one before the final), or the titre would be zero or less.
      const row = b.trials.find((t) => t.trial === detail.trial);
      const outOfOrder =
        b.selected.field === "finalReadingML"
          ? row?.initialReadingML != null && a.typedML <= row.initialReadingML + 1e-9
          : row?.finalReadingML != null && a.typedML >= row.finalReadingML - 1e-9;
      if (outOfOrder) return refuse("out_of_order", [ev("reading_refused", { ...detail, reason: "out_of_order" })]);
      return null;
    }
    case "calculate": {
      if (!b.selected) return refuse("no_cell");
      const trial = b.selected.column + 1;
      const t = b.trials.find((x) => x.trial === trial);
      const titre = t ? trialVolumeML(t) : null;
      if (titre === null && t?.initialReadingML != null && t.finalReadingML !== null) return refuse("titre_not_positive");
      if (titre === null) return refuse("calculate_not_yet");
      return null;
    }
  }
}

const readingDetail = (b: Bench, cell: Cell, typedML: number) => ({
  trial: cell.column + 1,
  field: cell.field,
  typedML,
  readingML: readingOf(b),
  buretteFilled: b.fillDrops !== null,
});

/** A fresh 25.00 mL sample in a clean flask, the burette refilled to 0.00 mL. */
const FRESH: Partial<Bench> = { stopcock: 0, fillDrops: 0, dispensedDrops: 0, sampleIn: true, landedDrops: 0, indicator: null };

/** What the action does, once `check` has let it through: the bench fields it changes, and the events to log. */
export function perform(b: Bench, a: Action): Done {
  switch (a.type) {
    case "goggles":
      return { patch: putOnGoggles(), events: [ev("put_on_goggles")] };
    case "indicator":
      return { patch: { indicator: a.id }, events: [ev("add_indicator", { indicator: a.id, drops: 2 })] };
    case "fill":
      return { patch: { fillDrops: a.aboveDrops, dispensedDrops: 0 }, events: [ev("fill_burette", { readingML: a.aboveDrops * DROP_ML })] };
    case "pipette":
      // The 25.00 mL pipette, filled to its mark, delivered into the flask.
      return { patch: { sampleIn: true, landedDrops: 0 }, events: [ev("pipette_sample", { volumeML: fillToMark(ANALYTE_VOLUME_ML).holdsML })] };
    case "new_trial":
      return { patch: FRESH, events: [ev("new_trial")] };
    case "restart_trial": {
      const trials = b.trials.map((t) => (t.trial === a.trial ? { ...t, initialReadingML: null, finalReadingML: null } : t));
      return {
        patch: {
          ...FRESH,
          swirling: false,
          trials,
          calculated: b.calculated.filter((n) => n !== a.trial),
          selected: { column: a.trial - 1, field: "initialReadingML" },
        },
        events: [ev("trial_restarted", { trial: a.trial })],
      };
    }
    case "stopcock":
      return { patch: { stopcock: clampOpen(a.open) }, events: [] };
    case "swirl":
      return { patch: { swirling: a.on }, events: [] };
    case "record": {
      const cell = b.selected!;
      const detail = readingDetail(b, cell, a.typedML);
      const existing = b.trials.find((t) => t.trial === detail.trial);
      const row: TrialData = { ...(existing ?? { trial: detail.trial, indicator: null, initialReadingML: null, finalReadingML: null, rough: false }), rough: cell.column === 0, [cell.field]: a.typedML };
      const trials = existing ? b.trials.map((t) => (t.trial === detail.trial ? row : t)) : [...b.trials, row].sort((x, y) => x.trial - y.trial);
      return {
        patch: {
          trials,
          calculated: b.calculated.filter((n) => n !== detail.trial),
          ...(cell.field === "initialReadingML" ? { selected: { column: cell.column, field: "finalReadingML" as const } } : {}),
        },
        events: [
          ev("record_reading", {
            ...detail,
            correct: b.fillDrops !== null && Math.abs(a.typedML - detail.readingML) <= DROP_ML + 1e-9,
            // For scoring the endpoint: what's in the flask as the final reading goes in, against what it needed.
            ...(cell.field === "finalReadingML" ? { flaskML: b.landedDrops * DROP_ML, equivalenceML: b.equivalenceML } : {}),
          }),
        ],
      };
    }
    case "calculate": {
      const cell = b.selected!;
      const trial = cell.column + 1;
      const titre = trialVolumeML(b.trials.find((x) => x.trial === trial)!);
      return {
        patch: {
          calculated: b.calculated.includes(trial) ? b.calculated : [...b.calculated, trial],
          ...(cell.column < 3 ? { selected: { column: cell.column + 1, field: "initialReadingML" as const } } : {}),
        },
        events: [ev("calculate_titre", { trial, titreML: titre })],
      };
    }
    case "flow": {
      const found = flowCheck(b, a.dispensed);
      const patch: Partial<Bench> = {};
      if (a.dispensed) patch.dispensedDrops = Math.min(CAPACITY_DROPS - (b.fillDrops ?? 0), b.dispensedDrops + a.dispensed);
      if (a.landed && b.sampleIn) patch.landedDrops = b.landedDrops + a.landed;
      else if (a.landed) patch.wasteDrops = b.wasteDrops + a.landed;
      if (found.close) patch.stopcock = 0;
      return { patch, events: found.close ? found.events : [] };
    }
  }
}

/**
 * Checks on drops that have just run out (the stopcock still open): the
 * burette running dry closes it (that trial can't give a titre); guided,
 * running well past the 0.00 line while bringing the meniscus onto the
 * scale closes it too, and counts as opening the stopcock too early.
 */
export function flowCheck(b: Bench, dispensed: number): FlowCheck {
  if (!dispensed || b.fillDrops === null || b.stopcock === 0) return { close: false };
  const nowML = (b.fillDrops + b.dispensedDrops + dispensed) * DROP_ML;
  if (remainingOf(b) - dispensed <= 0) {
    const trial = openTrial(b);
    return { close: true, why: "ran_out", trial, events: [ev("burette_ran_out", { trial })] };
  }
  if (guided(b) && b.stepId === "drain-1" && nowML > DRAIN_LIMIT_ML + 1e-9) {
    return { close: true, why: "drained_too_far", events: [ev("drained_too_far", { readingML: Math.round(nowML * 100) / 100 })] };
  }
  return { close: false };
}

/**
 * "Check my answers" (the results sheet): each calculation filled in,
 * changed since its last check and not locked gets a check, logged for
 * scoring. Works on the attempt record (checks are counted from its log).
 */
export function answerChecks(record: AttemptRecord, draft: Record<string, AnswerValue>): ModelEvent[] {
  const out: ModelEvent[] = [];
  for (const id of CALCULATION_IDS) {
    const st = checkState(record, id);
    const text = String(draft[ANSWER_IDS[id]] ?? "").trim();
    if (st.locked || !text || text === st.lastText) continue;
    const { ok, off } = checkAnswer(record, draft, id);
    out.push(ev("answer_checked", { answer: id, text, ok, off }));
  }
  return out;
}

/** Controls a golden run holds over time (§9a): the stopcock's opening, and swirling. */
export type Controls = { stopcock?: number; swirl?: boolean };

export const titrationModel: LabModel<Bench, Action, RefusalReason, Controls> = {
  apply(b, a) {
    const no = check(b, a);
    if (no) return no;
    const { patch, events } = perform(b, a);
    return { state: { ...b, ...patch }, events };
  },
  /** Liquid runs out at the stopcock's rate, in whole drops, landing at once (the 3D page shows them falling). */
  tick(b, _controls, dt) {
    const rate = flowRate(b.stopcock) / DROP_ML;
    if (rate === 0) return { state: b.flowCarry ? { ...b, flowCarry: 0 } : b, events: [] };
    const whole = b.flowCarry + rate * dt;
    const drops = Math.min(Math.floor(whole + 1e-9), remainingOf(b));
    const { patch, events } = perform(b, { type: "flow", dispensed: drops, landed: drops });
    return { state: { ...b, ...patch, flowCarry: whole - drops }, events };
  },
};
