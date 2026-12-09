import { LAB_ID, LAB_VERSION } from "./constants";
import type { IndicatorId } from "./indicators";

// The attempt record: everything one student attempt produces, ready for a
// separate scoring module and (after v1) saving and grade passback. The
// functions here only build the record; each returns a new record and leaves
// the old one unchanged. Times are ISO 8601 strings from an injectable clock.

export type Clock = () => Date;
const systemClock: Clock = () => new Date();

export type AttemptMode = "guided" | "free_play";

export type AttemptHeader = {
  labId: typeof LAB_ID;
  version: string;
  attemptId: string;
  mode: AttemptMode;
  startedAt: string;
  endedAt: string | null;
  unknown: { concentrationM: number; seed: number };
};

export type LabEvent = {
  /** Order in the log, from 1. */
  seq: number;
  at: string;
  /** What happened, e.g. "pipette_sample", "add_indicator", "open_stopcock". */
  type: string;
  detail: Record<string, unknown>;
};

export type TrialData = {
  /** Trial number, from 1. */
  trial: number;
  indicator: IndicatorId | null;
  /** Burette readings, mL (0.05 mL resolution). */
  initialReadingML: number | null;
  finalReadingML: number | null;
  /** True for a quick rough trial before the precise ones. */
  rough: boolean;
  notes?: string;
};

export type AnswerValue = string | number | null;

export type AttemptRecord = {
  header: AttemptHeader;
  events: LabEvent[];
  trials: TrialData[];
  answers: Record<string, AnswerValue>;
};

const newId = () => globalThis.crypto.randomUUID();

/** Starts a new attempt record. */
export function startAttempt(options: {
  unknown: { concentrationM: number; seed: number };
  mode: AttemptMode;
  attemptId?: string;
  clock?: Clock;
}): AttemptRecord {
  const clock = options.clock ?? systemClock;
  return {
    header: {
      labId: LAB_ID,
      version: LAB_VERSION,
      attemptId: options.attemptId ?? newId(),
      mode: options.mode,
      startedAt: clock().toISOString(),
      endedAt: null,
      unknown: { ...options.unknown },
    },
    events: [],
    trials: [],
    answers: {},
  };
}

function assertOpen(record: AttemptRecord) {
  if (record.header.endedAt !== null) throw new Error("This attempt has ended.");
}

/** Adds a timestamped event to the log. */
export function logEvent(
  record: AttemptRecord,
  type: string,
  detail: Record<string, unknown> = {},
  clock: Clock = systemClock,
): AttemptRecord {
  assertOpen(record);
  const event: LabEvent = { seq: record.events.length + 1, at: clock().toISOString(), type, detail: { ...detail } };
  return { ...record, events: [...record.events, event] };
}

/** Adds a trial, or updates it if that trial number already exists (fields given replace old ones). */
export function recordTrial(
  record: AttemptRecord,
  trial: Partial<TrialData> & { trial: number },
): AttemptRecord {
  assertOpen(record);
  if (!Number.isInteger(trial.trial) || trial.trial < 1) throw new RangeError("Trial numbers start at 1.");
  const existing = record.trials.find((t) => t.trial === trial.trial);
  const base: TrialData = existing ?? {
    trial: trial.trial,
    indicator: null,
    initialReadingML: null,
    finalReadingML: null,
    rough: false,
  };
  const next: TrialData = { ...base, ...trial };
  const trials = existing
    ? record.trials.map((t) => (t.trial === trial.trial ? next : t))
    : [...record.trials, next].sort((a, b) => a.trial - b.trial);
  return { ...record, trials };
}

/** Records (or replaces) the answer to a question. */
export function setAnswer(record: AttemptRecord, questionId: string, value: AnswerValue): AttemptRecord {
  assertOpen(record);
  return { ...record, answers: { ...record.answers, [questionId]: value } };
}

/** Ends the attempt (no more changes). */
export function endAttempt(record: AttemptRecord, clock: Clock = systemClock): AttemptRecord {
  assertOpen(record);
  return { ...record, header: { ...record.header, endedAt: clock().toISOString() } };
}

/**
 * Volume delivered in a trial, mL (final − initial), or null until both
 * readings exist. A final reading at or above the initial one gives no titre
 * (the lab refuses such a reading; older records may still hold one), so a
 * titre is never zero or negative.
 */
export function trialVolumeML(trial: TrialData): number | null {
  if (trial.initialReadingML === null || trial.finalReadingML === null) return null;
  const titre = Math.round((trial.finalReadingML - trial.initialReadingML) * 100) / 100;
  return titre > 0 ? titre : null;
}
