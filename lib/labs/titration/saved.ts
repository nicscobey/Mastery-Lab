import type { AnswerValue, AttemptMode, AttemptRecord, LabEvent, TrialData } from "./attempt";
import { LAB_ID } from "./constants";
import { INDICATORS, type IndicatorId } from "./indicators";

// A saved attempt (docs/lab-attempts-design.md §4): what the server returns
// from start_lab_attempt / hand_in_lab_attempt / get_lab_attempt, and the
// bench to resume from (`resume_state`). Everything from the server is
// checked here before the lab uses it; nothing in it is trusted to be well
// formed (the student can save anything through the RPCs).

/** The bench and the guide, as saved. Liquid is in whole drops, so the burette and flask stay in step. */
export type ResumeState = {
  v: 1;
  /** The guide's step id (guided); null in free play or once Salty has finished. */
  stepId: string | null;
  /** Salty's reactions already said (each kind of mistake is corrected once for free). */
  fired: string[];
  goggles: boolean;
  indicator: IndicatorId | null;
  /** The reading just after filling, in drops; null while the burette is empty. */
  fillDrops: number | null;
  dispensedDrops: number;
  landedDrops: number;
  wasteDrops: number;
  sampleIn: boolean;
  /** Trials whose titre has been calculated. */
  calculated: number[];
  selected: { column: number; field: "initialReadingML" | "finalReadingML" } | null;
  /** Readings Salty has questioned (picks his next "Are you sure?"). */
  misreads: number;
};

export type SavedScore = { scoringVersion: string; total: number; areas: unknown[] };

export type SavedAttempt = {
  attemptId: string;
  /** Whose attempt it is ("" if the payload didn't say). */
  studentId: string;
  mode: AttemptMode;
  status: "in_progress" | "handed_in" | "abandoned";
  startedAt: string;
  endedAt: string | null;
  revision: number;
  lastEventSeq: number;
  events: LabEvent[];
  trials: TrialData[];
  answers: Record<string, AnswerValue>;
  resume: ResumeState | null;
  /** The simulation's parameter (the unknown, which the lab needs to draw the color change); only from start. */
  sim: number | null;
  /** The unknown, once handed in (or for a teacher). */
  unknown: { concentrationM: number; seed: number } | null;
  score: SavedScore | null;
};

type Json = Record<string, unknown>;
const isObject = (x: unknown): x is Json => typeof x === "object" && x !== null && !Array.isArray(x);
const isInt = (x: unknown, min = -Infinity, max = Infinity): x is number => Number.isInteger(x) && (x as number) >= min && (x as number) <= max;
const num = (x: unknown): number | null => {
  const n = typeof x === "string" ? Number(x) : x;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const DROPS = 2000; // 50 mL burette, 0.05 mL drops, with room to spare.

/** The saved bench, or null if there isn't one or it isn't valid (then the lab starts the step's setup afresh). */
export function parseResumeState(x: unknown): ResumeState | null {
  if (!isObject(x) || x.v !== 1) return null;
  const { stepId, fired, goggles, indicator, fillDrops, dispensedDrops, landedDrops, wasteDrops, sampleIn, calculated, selected, misreads } = x;
  if (stepId !== null && typeof stepId !== "string") return null;
  if (!Array.isArray(fired) || !fired.every((f) => typeof f === "string")) return null;
  if (typeof goggles !== "boolean" || typeof sampleIn !== "boolean") return null;
  if (indicator !== null && !(typeof indicator === "string" && indicator in INDICATORS)) return null;
  if (fillDrops !== null && !isInt(fillDrops, -DROPS, DROPS)) return null;
  if (!isInt(dispensedDrops, 0, DROPS) || !isInt(landedDrops, 0, DROPS) || !isInt(wasteDrops, 0, 10 * DROPS)) return null;
  if (!Array.isArray(calculated) || !calculated.every((t) => isInt(t, 1, 20))) return null;
  if (
    selected !== null &&
    !(isObject(selected) && isInt(selected.column, 0, 20) && (selected.field === "initialReadingML" || selected.field === "finalReadingML"))
  )
    return null;
  if (!isInt(misreads, 0, 1000)) return null;
  return {
    v: 1,
    stepId,
    fired: [...fired],
    goggles,
    indicator: indicator as IndicatorId | null,
    fillDrops,
    dispensedDrops,
    landedDrops,
    wasteDrops,
    sampleIn,
    calculated: [...calculated],
    selected: selected === null ? null : { column: selected.column as number, field: selected.field as "initialReadingML" | "finalReadingML" },
    misreads,
  };
}

function parseTrial(x: unknown): TrialData | null {
  if (!isObject(x) || !isInt(x.trial, 1, 20)) return null;
  const reading = (v: unknown) => (v === null || v === undefined ? null : num(v));
  const indicator = typeof x.indicator === "string" && x.indicator in INDICATORS ? (x.indicator as IndicatorId) : null;
  return {
    trial: x.trial,
    indicator,
    initialReadingML: reading(x.initialReadingML),
    finalReadingML: reading(x.finalReadingML),
    rough: x.rough === true,
    ...(typeof x.notes === "string" ? { notes: x.notes } : {}),
  };
}

function parseEvent(x: unknown): LabEvent | null {
  if (!isObject(x) || !isInt(x.seq, 1) || typeof x.type !== "string") return null;
  const at = typeof x.at === "string" ? x.at : typeof x.received_at === "string" ? x.received_at : "";
  return { seq: x.seq, at, type: x.type, detail: isObject(x.detail) ? { ...x.detail } : {} };
}

/** A server payload as a saved attempt; throws if it isn't one. */
export function parseSavedAttempt(x: unknown): SavedAttempt {
  if (!isObject(x) || typeof x.attempt_id !== "string" || x.lab_id !== LAB_ID) throw new Error("Not a titration attempt.");
  const mode = x.mode === "guided" || x.mode === "free_play" ? x.mode : null;
  const status = x.status === "in_progress" || x.status === "handed_in" || x.status === "abandoned" ? x.status : null;
  if (!mode || !status || typeof x.started_at !== "string" || !isInt(x.revision, 0) || !isInt(x.last_event_seq, 0)) {
    throw new Error("Not a titration attempt.");
  }
  const events = (Array.isArray(x.events) ? x.events : []).map(parseEvent).filter((e): e is LabEvent => e !== null);
  const trials = (Array.isArray(x.trials) ? x.trials : []).map(parseTrial).filter((t): t is TrialData => t !== null);
  const answers: Record<string, AnswerValue> = {};
  if (isObject(x.answers)) {
    for (const [k, v] of Object.entries(x.answers)) {
      if (typeof v === "string" || (typeof v === "number" && Number.isFinite(v)) || v === null) answers[k] = v;
    }
  }
  const sim = isObject(x.sim) ? num(x.sim.c) : null;
  const unknownM = isObject(x.unknown) ? num(x.unknown.concentration_m) : null;
  const seed = isObject(x.unknown) ? num(x.unknown.seed) : null;
  const total = isObject(x.score) ? num(x.score.total) : null;
  return {
    attemptId: x.attempt_id,
    studentId: typeof x.student_id === "string" ? x.student_id : "",
    mode,
    status,
    startedAt: x.started_at,
    endedAt: typeof x.ended_at === "string" ? x.ended_at : null,
    revision: x.revision,
    lastEventSeq: x.last_event_seq,
    events,
    trials: trials.sort((a, b) => a.trial - b.trial),
    answers,
    resume: parseResumeState(x.resume_state),
    sim,
    unknown: unknownM === null ? null : { concentrationM: unknownM, seed: seed ?? 0 },
    score:
      isObject(x.score) && total !== null && typeof x.score.scoring_version === "string" && Array.isArray(x.score.areas)
        ? { scoringVersion: x.score.scoring_version, total, areas: x.score.areas }
        : null,
  };
}

/**
 * The attempt record for a saved attempt. The unknown is the server's (once
 * handed in), or else `simM`, the simulation's copy, which the lab already has.
 */
export function recordOf(saved: SavedAttempt, version: string, simM?: number): AttemptRecord {
  const unknown = saved.unknown ?? { concentrationM: saved.sim ?? simM ?? NaN, seed: 0 };
  return {
    header: {
      labId: LAB_ID,
      version,
      attemptId: saved.attemptId,
      mode: saved.mode,
      startedAt: saved.startedAt,
      endedAt: saved.endedAt,
      unknown,
    },
    events: saved.events,
    trials: saved.trials,
    answers: saved.answers,
  };
}
