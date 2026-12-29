import { listed, parseList, type BoneList } from "./bones";
import { drawPractical, MAX_ANSWER } from "./practical";
import { stepsOf, type Region } from "./region";
import { parseResumeState, type ResumeState } from "./resume";
import { TRIES, type DissectionRecord, type LayerRow } from "./scoring";

// A saved dissection: what the server returns from start_lab_attempt,
// hand_in_lab_attempt and get_lab_attempt. A student can save anything
// through those, so nothing in it is trusted to be well formed: what doesn't
// belong to this region is dropped here.

export type Mode = "guided" | "free_play";
export type LabEvent = { seq: number; at: string; type: string; detail: Record<string, unknown> };
export type SavedDissection = {
  attemptId: string;
  studentId: string;
  mode: Mode;
  status: "in_progress" | "handed_in" | "abandoned";
  startedAt: string;
  endedAt: string | null;
  revision: number;
  lastEventSeq: number;
  events: LabEvent[];
  rows: LayerRow[];
  answers: Record<string, string>;
  /** The bone list the attempt was started with, which it keeps. Null for muscles, and for bone labs started before there were lists. */
  list: BoneList | null;
  resume: ResumeState | null;
  score: { scoringVersion: string; total: number; areas: unknown[] } | null;
};

type Json = Record<string, unknown>;
const isObject = (x: unknown): x is Json => typeof x === "object" && x !== null && !Array.isArray(x);
const isCount = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0;

/** One row for each of the region's layers, or bones, in order. */
export function parseRows(x: unknown, region: Region): LayerRow[] {
  const list = Array.isArray(x) ? x.filter(isObject) : [];
  return stepsOf(region).map((l) => {
    const r = list.find((y) => y.layer === l.id);
    const gave = Array.isArray(r?.gave) ? r.gave.filter((g): g is string => typeof g === "string" && !!l.check && (l.check.choices as string[]).includes(g)) : [];
    return { layer: l.id, opened: r?.opened === true, gave: gave.slice(0, TRIES) };
  });
}

/** The answers to this attempt's own questions; anything else is dropped. */
export function parseAnswers(x: unknown, region: Region, attemptId: string): Record<string, string> {
  if (!isObject(x)) return {};
  return Object.fromEntries(drawPractical(region, attemptId).flatMap((s) => { const a = x[s.id]; return typeof a === "string" && a.trim() ? [[s.id, a.trim().slice(0, MAX_ANSWER)]] : []; }));
}

function parseEvent(x: unknown): LabEvent[] {
  if (!isObject(x) || !isCount(x.seq) || typeof x.type !== "string") return [];
  return [{ seq: x.seq, at: typeof x.at === "string" ? x.at : "", type: x.type, detail: isObject(x.detail) ? { ...x.detail } : {} }];
}

/** A server payload as a saved dissection of this region; throws if it isn't one. `whole`: the region with every bone, narrowed here to the attempt's own list. */
export function parseSavedDissection(x: unknown, labId: string, whole: Region): SavedDissection {
  if (!isObject(x) || typeof x.attempt_id !== "string" || x.lab_id !== labId) throw new Error("Not this lab's attempt.");
  const mode = x.mode === "guided" || x.mode === "free_play" ? x.mode : null;
  const status = x.status === "in_progress" || x.status === "handed_in" || x.status === "abandoned" ? x.status : null;
  if (!mode || !status || typeof x.started_at !== "string" || !isCount(x.revision) || !isCount(x.last_event_seq)) throw new Error("Not a lab attempt.");
  const list = whole.set ? parseList(x.bone_list) : null;
  // Which bones it asks about isn't known: better no lab than the wrong questions.
  if (list === undefined) throw new Error("Not a bone list.");
  const region = listed(whole, list);
  const score = isObject(x.score) ? x.score : null, total = Number(score?.total);
  return {
    attemptId: x.attempt_id,
    studentId: typeof x.student_id === "string" ? x.student_id : "",
    mode,
    status,
    startedAt: x.started_at,
    endedAt: typeof x.ended_at === "string" ? x.ended_at : null,
    revision: x.revision,
    lastEventSeq: x.last_event_seq,
    events: (Array.isArray(x.events) ? x.events : []).flatMap(parseEvent).sort((a, b) => a.seq - b.seq),
    rows: parseRows(x.trials, region),
    answers: parseAnswers(x.answers, region, x.attempt_id),
    list,
    resume: parseResumeState(x.resume_state),
    score: score && Number.isFinite(total) && typeof score.scoring_version === "string" && Array.isArray(score.areas) ? { scoringVersion: score.scoring_version, total, areas: score.areas } : null,
  };
}

export const recordOf = (a: SavedDissection): DissectionRecord => ({ attemptId: a.attemptId, rows: a.rows, answers: a.answers, events: a.events });
