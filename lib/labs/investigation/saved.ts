import { BASE_G, FIRST_JARS, LAB_ID, POWDER_G, PROOF_MAX, SCORING_VERSION, SUBSTANCES, isSub, isTest, type Jar, type SubId, type TestId } from "./constants";
import { TYPED_MAX, replay, type Guess, type State } from "./model";
import { isProofPoints, scoreOf, type Reading, type Score } from "./scoring";

// A saved attempt at the unlabeled jar: what the server returns from
// start_lab_attempt, hand_in_lab_attempt and get_lab_attempt. Everything is
// checked here before the lab uses it: a student can save anything through
// the database's functions. The log is the investigation (model.ts replays
// it); `answers` has the case and the proof; `resume_state` has only what's
// typed or picked but not sent yet.

export type LabEvent = { seq: number; at: string; type: string; detail: Record<string, unknown> };

/** What's picked or typed and not sent yet, so coming back loses nothing. */
export type Drafts = {
  /** Predictions for the test being planned. */
  guesses: Partial<Record<SubId, Guess>>;
  checks: Record<string, string>;
  observed: "y" | "n" | null;
  masses: { before: string; after: string; lost: string };
  subs: SubId[];
};
export type CaseDraft = { who: SubId | ""; run: SubId | ""; by: TestId | ""; proof: string };
export const emptyDrafts = (): Drafts => ({ guesses: {}, checks: {}, observed: null, masses: { before: "", after: "", lost: "" }, subs: [] });
export const emptyCase = (): CaseDraft => ({ who: "", run: "", by: "", proof: "" });

export type SavedInvestigation = {
  attemptId: string;
  labId: string;
  labVersion: string;
  studentId: string;
  status: "in_progress" | "handed_in" | "abandoned";
  startedAt: string;
  endedAt: string | null;
  revision: number;
  lastEventSeq: number;
  events: LabEvent[];
  answers: CaseDraft;
  drafts: Drafts;
  /** What's in the jar. It runs the bench, as titration's unknown does; the report uses it too. */
  jar: Jar | null;
  /** The teacher's reading of the proof, once there is one. */
  reading: Reading | null;
};

type Json = Record<string, unknown>;
const isObject = (x: unknown): x is Json => typeof x === "object" && x !== null && !Array.isArray(x);
const isInt = (x: unknown, min: number): x is number => Number.isInteger(x) && (x as number) >= min;
const str = (x: unknown, max: number) => (typeof x === "string" ? x.slice(0, max) : "");

export function parseJar(x: unknown): Jar | null {
  if (!isObject(x)) return null;
  const [powderG, baseG] = [Number(x.powder_g), Number(x.base_g)];
  if (!isSub(x.jar) || !(powderG > 0 && powderG < 100) || !(baseG > 0 && baseG < 1000)) return null;
  return { jar: x.jar, powderG, baseG };
}

export function parseDrafts(x: unknown): Drafts {
  const d = emptyDrafts();
  if (!isObject(x) || x.v !== 1) return d;
  if (isObject(x.guesses)) for (const [k, g] of Object.entries(x.guesses)) if (isSub(k) && isObject(g) && (g.v === "y" || g.v === "n")) d.guesses[k] = { v: g.v, ...(typeof g.g === "string" ? { g: str(g.g, TYPED_MAX) } : {}) };
  if (isObject(x.checks)) for (const [k, v] of Object.entries(x.checks).slice(0, 40)) if (typeof v === "string") d.checks[str(k, 40)] = str(v, 40);
  if (x.observed === "y" || x.observed === "n") d.observed = x.observed;
  if (isObject(x.masses)) d.masses = { before: str(x.masses.before, TYPED_MAX), after: str(x.masses.after, TYPED_MAX), lost: str(x.masses.lost, TYPED_MAX) };
  if (Array.isArray(x.subs)) d.subs = SUBSTANCES.filter((s) => (x.subs as unknown[]).includes(s));
  return d;
}
export const draftsToSave = (d: Drafts) => ({ v: 1 as const, ...d });

export function parseCase(x: unknown): CaseDraft {
  if (!isObject(x)) return emptyCase();
  return { who: isSub(x.who) ? x.who : "", run: isSub(x.run) ? x.run : "", by: isTest(x.by) ? x.by : "", proof: str(x.proof, PROOF_MAX) };
}

function parseEvent(x: unknown): LabEvent | null {
  if (!isObject(x) || !isInt(x.seq, 1) || typeof x.type !== "string") return null;
  return { seq: x.seq, at: typeof x.at === "string" ? x.at : "", type: x.type, detail: isObject(x.detail) ? x.detail : {} };
}

function parseReading(x: unknown): Reading | null {
  if (!isObject(x) || !isInt(x.version, 1)) return null;
  const points = Number(x.points);
  return isProofPoints(points) ? { points, note: str(x.note, 1000), readAt: str(x.read_at, 60), version: x.version } : null;
}

/** A server payload as a saved attempt; throws if it isn't one. */
export function parseSavedInvestigation(x: unknown): SavedInvestigation {
  if (!isObject(x) || typeof x.attempt_id !== "string" || x.lab_id !== LAB_ID) throw new Error("Not an investigation.");
  const status = x.status === "in_progress" || x.status === "handed_in" || x.status === "abandoned" ? x.status : null;
  if (!status || typeof x.started_at !== "string" || !isInt(x.revision, 0) || !isInt(x.last_event_seq, 0)) throw new Error("Not an investigation.");
  return {
    attemptId: x.attempt_id,
    labId: LAB_ID,
    labVersion: typeof x.lab_version === "string" ? x.lab_version : "1.0.0",
    studentId: typeof x.student_id === "string" ? x.student_id : "",
    status,
    startedAt: x.started_at,
    endedAt: typeof x.ended_at === "string" ? x.ended_at : null,
    revision: x.revision,
    lastEventSeq: x.last_event_seq,
    events: (Array.isArray(x.events) ? x.events : []).map(parseEvent).filter((e): e is LabEvent => e !== null).sort((a, b) => a.seq - b.seq),
    answers: parseCase(x.answers),
    drafts: parseDrafts(x.resume_state),
    jar: parseJar(x.sim) ?? parseJar(x.unknown),
    reading: parseReading(x.reading),
  };
}

/** The investigation as the student left it. */
export const stateOf = (saved: SavedInvestigation): State | null => (saved.jar ? replay(saved.events, saved.jar) : null);

/** The score of a handed-in attempt: worked out from the log every time, with the teacher's points once the proof is read. */
export function investigationScore(saved: SavedInvestigation): Score | null {
  const s = saved.status === "handed_in" ? stateOf(saved) : null;
  return s ? scoreOf(s, saved.reading) : null;
}

/** The text that's signed and stored when a teacher reads the proof (public.save_lab_reading checks it). */
export function scoreToSign(saved: SavedInvestigation, points: number, note: string, version: number): { version: string; text: string } | null {
  const s = saved.status === "handed_in" ? stateOf(saved) : null;
  if (!s || !isProofPoints(points)) return null;
  const score = scoreOf(s, { points, note, readAt: "", version });
  return { version: SCORING_VERSION, text: JSON.stringify({ total: score.total, outOf: 100, areas: score.areas, reading: { points, note } }) };
}

/** A jar drawn on this page (Preview, or a server that can't be reached): not one it has just had. */
export function drawJar(seen: readonly SubId[] = [], random: () => number = Math.random): Jar {
  const one = <T,>(from: readonly T[]) => from[Math.floor(random() * from.length)];
  const fresh = SUBSTANCES.filter((s) => !seen.includes(s));
  return { jar: one(!seen.length ? FIRST_JARS : fresh.length ? fresh : SUBSTANCES), powderG: one(POWDER_G), baseG: one(BASE_G) };
}
