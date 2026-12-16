import { CYLINDER, LAB_ID, METALS, SAMPLES, type MetalId } from "./constants";
import { initialBench, type Bench, type Place, type Row } from "./model";
import type { BenchSetup } from "./randomize";
import type { AnswerValue, DensityRecord } from "./scoring";

// A saved density attempt: what the server returns from start_lab_attempt,
// hand_in_lab_attempt and get_lab_attempt
// (supabase/migrations/20261229120000_mastery_lab_density_attempts.sql).
// Everything from the server is checked here before the lab uses it: a
// student can save anything through the RPCs, so nothing in it is trusted to
// be well formed.
//
// The page gets `sim` (the samples' masses and volumes, the starting water:
// what's on the bench) and never the metal; `unknown` (the metal) comes only
// once the attempt is handed in, or for a teacher.

export type Mode = "guided" | "free_play";
export type LabEvent = { seq: number; at: string; type: string; detail: Record<string, unknown> };
export type CheckState = { tries: number; right: boolean; locked: boolean; off: "number" | "unit" | "sigfigs" | null; lastText: string | null };

/** The bench and the page around it, as saved (the data table is saved as `trials`). */
export type ResumeState = {
  v: 1;
  goggles: boolean;
  boat: boolean;
  tareG: number;
  samples: { at: Place; wet: boolean }[];
  waterML: number;
  splashed: number | null;
  beakerML: number;
  /** Salty's briefing lines already read (guided). */
  briefing: number;
  /** Check my answers, per calculation. */
  checks: Record<string, CheckState>;
};

export type SavedDensityAttempt = {
  attemptId: string;
  /** The lab version it was started on (it chooses the rubric: scoring.ts). */
  labVersion: string;
  studentId: string;
  mode: Mode;
  status: "in_progress" | "handed_in" | "abandoned";
  startedAt: string;
  endedAt: string | null;
  revision: number;
  lastEventSeq: number;
  events: LabEvent[];
  rows: Row[];
  answers: Record<string, AnswerValue>;
  resume: ResumeState | null;
  /** The bench's samples and starting water (from start only). */
  sim: BenchSetup | null;
  /** The metal: once handed in, or for a teacher. */
  unknown: { metal: MetalId } | null;
  score: { scoringVersion: string; total: number; areas: unknown[] } | null;
};

type Json = Record<string, unknown>;
const isObject = (x: unknown): x is Json => typeof x === "object" && x !== null && !Array.isArray(x);
const isInt = (x: unknown, min = -Infinity, max = Infinity): x is number => Number.isInteger(x) && (x as number) >= min && (x as number) <= max;
const num = (x: unknown): number | null => {
  const n = typeof x === "string" && x.trim() !== "" ? Number(x) : x;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const inRange = (x: unknown, min: number, max: number): number | null => {
  const n = num(x);
  return n !== null && n >= min && n <= max ? n : null;
};
const PLACES: readonly Place[] = ["dish", "balance", "carried", "cylinder", "towel"];
const OFF = ["number", "unit", "sigfigs"] as const;

/** The bench's samples and water from the server's `sim`; null if it isn't valid. */
export function parseSim(x: unknown): BenchSetup | null {
  if (!isObject(x) || !Array.isArray(x.samples) || x.samples.length !== SAMPLES) return null;
  const startWaterML = inRange(x.start_water_ml, 0, CYLINDER.capacityML);
  const samples = x.samples.map((s) => {
    if (!isObject(s)) return null;
    const massG = inRange(s.mass_g, 0.01, 1000);
    const volumeML = inRange(s.volume_ml, 0.01, 50);
    return massG === null || volumeML === null ? null : { massG, volumeML };
  });
  if (startWaterML === null || samples.some((s) => s === null)) return null;
  return { samples: samples as BenchSetup["samples"], startWaterML };
}

function parseCheck(x: unknown): CheckState | null {
  if (!isObject(x) || !isInt(x.tries, 0, 100) || typeof x.right !== "boolean" || typeof x.locked !== "boolean") return null;
  const off = OFF.find((o) => o === x.off) ?? null;
  return { tries: x.tries, right: x.right, locked: x.locked, off, lastText: typeof x.lastText === "string" ? x.lastText.slice(0, 200) : null };
}

/** The saved bench, or null if there isn't one or it isn't valid (then the lab starts from the beginning of the bench). */
export function parseResumeState(x: unknown): ResumeState | null {
  if (!isObject(x) || x.v !== 1) return null;
  const { goggles, boat, samples, splashed, briefing, checks } = x;
  const tareG = inRange(x.tareG, 0, 1000);
  const waterML = inRange(x.waterML, 0, CYLINDER.capacityML);
  const beakerML = inRange(x.beakerML, 0, 1000);
  if (typeof goggles !== "boolean" || typeof boat !== "boolean" || tareG === null || waterML === null || beakerML === null) return null;
  if (!Array.isArray(samples) || samples.length !== SAMPLES) return null;
  const parsed = samples.map((s) => (isObject(s) && PLACES.includes(s.at as Place) && typeof s.wet === "boolean" ? { at: s.at as Place, wet: s.wet } : null));
  if (parsed.some((s) => s === null)) return null;
  // Only one thing on the balance, and only one in hand.
  if (parsed.filter((s) => s!.at === "balance").length > 1 || parsed.filter((s) => s!.at === "carried").length > 1) return null;
  if (splashed !== null && !isInt(splashed, 0, SAMPLES - 1)) return null;
  if (!isInt(briefing, 0, 100)) return null;
  const parsedChecks: Record<string, CheckState> = {};
  if (isObject(checks)) {
    for (const [k, v] of Object.entries(checks)) {
      const c = parseCheck(v);
      if (c && /^[a-z_0-9]{1,40}$/.test(k)) parsedChecks[k] = c;
    }
  }
  return { v: 1, goggles, boat, tareG, samples: parsed as ResumeState["samples"], waterML, splashed, beakerML, briefing, checks: parsedChecks };
}

/** The data table as saved; always three rows (a missing or bad value is blank). */
export function parseRows(x: unknown): Row[] {
  const list = Array.isArray(x) ? x : [];
  return Array.from({ length: SAMPLES }, (_, i) => {
    const r = list[i];
    if (!isObject(r)) return { massG: null, initialML: null, finalML: null };
    return { massG: inRange(r.massG, 0, 1000), initialML: inRange(r.initialML, 0, 1000), finalML: inRange(r.finalML, 0, 1000) };
  });
}

function parseEvent(x: unknown): LabEvent | null {
  if (!isObject(x) || !isInt(x.seq, 1) || typeof x.type !== "string") return null;
  const at = typeof x.at === "string" ? x.at : typeof x.received_at === "string" ? x.received_at : "";
  return { seq: x.seq, at, type: x.type, detail: isObject(x.detail) ? { ...x.detail } : {} };
}

/** A server payload as a saved density attempt; throws if it isn't one. */
export function parseSavedDensityAttempt(x: unknown): SavedDensityAttempt {
  if (!isObject(x) || typeof x.attempt_id !== "string" || x.lab_id !== LAB_ID) throw new Error("Not a density attempt.");
  const mode = x.mode === "guided" || x.mode === "free_play" ? x.mode : null;
  const status = x.status === "in_progress" || x.status === "handed_in" || x.status === "abandoned" ? x.status : null;
  if (!mode || !status || typeof x.started_at !== "string" || !isInt(x.revision, 0) || !isInt(x.last_event_seq, 0)) {
    throw new Error("Not a density attempt.");
  }
  const answers: Record<string, AnswerValue> = {};
  if (isObject(x.answers)) {
    for (const [k, v] of Object.entries(x.answers)) {
      if (typeof v === "string" || (typeof v === "number" && Number.isFinite(v)) || v === null) answers[k] = v;
    }
  }
  const unknown = isObject(x.unknown) ? x.unknown : null;
  const metal = unknown ? (METALS.find((m) => m.id === unknown.metal)?.id ?? null) : null;
  const total = isObject(x.score) ? num(x.score.total) : null;
  return {
    attemptId: x.attempt_id,
    labVersion: typeof x.lab_version === "string" ? x.lab_version : "1.0.0",
    studentId: typeof x.student_id === "string" ? x.student_id : "",
    mode,
    status,
    startedAt: x.started_at,
    endedAt: typeof x.ended_at === "string" ? x.ended_at : null,
    revision: x.revision,
    lastEventSeq: x.last_event_seq,
    events: (Array.isArray(x.events) ? x.events : []).map(parseEvent).filter((e): e is LabEvent => e !== null).sort((a, b) => a.seq - b.seq),
    rows: parseRows(x.trials),
    answers,
    resume: parseResumeState(x.resume_state),
    sim: parseSim(x.sim),
    unknown: metal ? { metal } : null,
    score:
      isObject(x.score) && total !== null && typeof x.score.scoring_version === "string" && Array.isArray(x.score.areas)
        ? { scoringVersion: x.score.scoring_version, total, areas: x.score.areas }
        : null,
  };
}

/** What scoring reads from a saved attempt. */
export const recordOf = (saved: SavedDensityAttempt): DensityRecord => ({ events: saved.events, rows: saved.rows, answers: saved.answers });

/** The bench to save (the data table goes separately, as `trials`). */
export function resumeOf(bench: Bench, page: { beakerML: number; briefing: number; checks: Record<string, CheckState> }): ResumeState {
  return {
    v: 1,
    goggles: bench.goggles,
    boat: bench.boat,
    tareG: bench.tareG,
    samples: bench.samples.map((s) => ({ at: s.at, wet: s.wet })),
    waterML: bench.waterML,
    splashed: bench.splashed,
    beakerML: page.beakerML,
    briefing: page.briefing,
    checks: page.checks,
  };
}

/** A saved bench back on the table: the balance already steady, the view back at the overview. */
export function benchFrom(setup: BenchSetup, mode: Mode, resume: ResumeState | null, rows: Row[]): Bench {
  const fresh: Bench = { ...initialBench(setup, mode), rows: rows.map((r) => ({ ...r })) };
  if (!resume) return fresh;
  return { ...fresh, goggles: resume.goggles, boat: resume.boat, tareG: resume.tareG, samples: resume.samples.map((s) => ({ ...s })), waterML: resume.waterML, splashed: resume.splashed };
}
