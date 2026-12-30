import { createClient } from "@/lib/supabase/server";
import { isSomeoneElses } from "@/lib/whose-page";
import { signingKey, signScore } from "@/lib/labs/signing";
import { isUuid } from "@/lib/classes";

// Saved lab attempts, the same for every lab (docs/lab-attempts-design.md):
// starting or resuming, handing in, and loading one back, with the same
// checks on what the page sends. Each lab's "use server" file passes in its
// own id, version, parser and scoring (lib/lab-attempt-actions.ts for
// titration). Progress saves go through the shared route handler
// app/api/labs/attempts/[attemptId]/save (so the page can save as it closes).
// Every call runs as the signed-in user; the database checks the rest
// (who may start, save, hand in or read an attempt). Scoring runs here, on
// the server, and a score is stored only with a valid signature.

export type AttemptError = { error: "not_student" | "unavailable" | "ended" | "elsewhere" | "someone_else" };
export type AttemptResult<Saved, Score> = { attempt: Saved; score: Score | null } | AttemptError;

/** What a lab brings to the shared attempt actions. */
export type AttemptLab<Saved extends { attemptId: string; status: string }, Score> = {
  labId: string;
  labVersion: string;
  scoringVersion: string;
  /** The rubric version for one attempt, when it isn't always `scoringVersion` (density: by the lab version it was started on). */
  scoringVersionOf?: (attempt: Saved) => string;
  /** Reads what the database returns (throws if it doesn't fit). */
  parse: (data: unknown) => Saved;
  /** A started attempt the page can't use (density: one without its samples) counts as unavailable. */
  usable?: (attempt: Saved) => boolean;
  /** The attempt's score, and its text to store if it has never been stored (lib/labs/<lab>/pending-score.ts). */
  scoreFor: (attempt: Saved) => { score: Score | null; toStore: string | null };
  /** A score as the database stored it. */
  stored: (s: { total: number; areas: unknown[]; scoringVersion: string }) => Score | null;
};

export type HandIn<Event = unknown, Row = unknown, Answer = unknown> = {
  attemptId: string;
  revision: number;
  tabId: string;
  /** Events not yet saved. */
  events: Event[];
  /** The lab's results table (titration's trials, density's rows). */
  trials: Row[];
  answers: Record<string, Answer>;
};

type DbError = { code?: string; message?: string } | null;
const failure = (error: DbError): AttemptError => {
  if (error?.code === "42501") return { error: "not_student" };
  if (error?.code === "55000" && error.message?.includes("open somewhere else")) return { error: "elsewhere" };
  if (error?.code === "55000") return { error: "ended" };
  return { error: "unavailable" };
};

/**
 * Resumes the student's attempt at this lab in this mode, or starts one
 * (`startNew`: abandons the one in progress first). Always for a lab
 * assignment open to the student, and guided: labs are done only when a
 * teacher assigns them. The database checks the same
 * (20270227120000_mastery_lab_labs_when_assigned.sql). `me`: whose page
 * asked, for the check of who is signed in.
 */
export async function startAttempt<Saved extends { attemptId: string; status: string }, Score>(
  lab: AttemptLab<Saved, Score>,
  mode: unknown,
  startNew: unknown,
  assignmentId: unknown,
  me: unknown,
): Promise<AttemptResult<Saved, Score>> {
  if (mode !== "guided" && mode !== "free_play") return { error: "unavailable" };
  if (typeof assignmentId !== "string" || !isUuid(assignmentId) || mode !== "guided") {
    return { error: "unavailable" };
  }
  if (await isSomeoneElses(me)) return { error: "someone_else" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_lab_attempt", {
    p_lab_id: lab.labId,
    p_lab_version: lab.labVersion,
    p_mode: mode,
    p_start_new: startNew === true,
    p_assignment_id: assignmentId,
  });
  // An assignment that's closed or archived isn't "not a student": say it can't be saved.
  if (error) return error.code === "42501" ? { error: "unavailable" } : failure(error);
  try {
    const attempt = lab.parse(data);
    if (lab.usable && !lab.usable(attempt)) return { error: "unavailable" };
    return { attempt, score: null };
  } catch {
    return { error: "unavailable" };
  }
}

/** Hands the attempt in (a final save in the same call), then, for a guided attempt, scores it here and stores the signed score. */
export async function handInAttempt<Saved extends { attemptId: string; status: string }, Score>(
  lab: AttemptLab<Saved, Score>,
  input: HandIn,
): Promise<AttemptResult<Saved, Score>> {
  if (!input || typeof input.attemptId !== "string" || !isUuid(input.attemptId) || typeof input.tabId !== "string" || !isUuid(input.tabId)) {
    return { error: "unavailable" };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hand_in_lab_attempt", {
    p_attempt_id: input.attemptId,
    p_revision: input.revision,
    p_tab_id: input.tabId,
    p_events: input.events,
    p_trials: input.trials,
    p_answers: input.answers,
  });
  if (error) return failure(error);
  let attempt: Saved;
  try {
    attempt = lab.parse(data);
  } catch {
    return { error: "unavailable" };
  }
  return { attempt, score: await scoreAndStore(lab, attempt) };
}

/**
 * An attempt and, once handed in, its score. A guided attempt handed in
 * without a stored score (the signing failed, or it was handed in some
 * other way) is scored now: the record is frozen, so the score is the same
 * whenever it's worked out. The student's report and a teacher's view both
 * load attempts through here.
 */
export async function getAttempt<Saved extends { attemptId: string; status: string }, Score>(
  lab: AttemptLab<Saved, Score>,
  attemptId: unknown,
): Promise<AttemptResult<Saved, Score>> {
  if (typeof attemptId !== "string" || !isUuid(attemptId)) return { error: "unavailable" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_lab_attempt", { p_attempt_id: attemptId });
  if (error) return failure(error);
  let attempt: Saved;
  try {
    attempt = lab.parse(data);
  } catch {
    return { error: "unavailable" };
  }
  if (attempt.status !== "handed_in") return { attempt, score: null };
  return { attempt, score: await scoreAndStore(lab, attempt) };
}

/** The attempt's score; one never stored is signed and stored now (it's retried on every load until it is). */
async function scoreAndStore<Saved extends { attemptId: string; status: string }, Score>(lab: AttemptLab<Saved, Score>, attempt: Saved): Promise<Score | null> {
  const { score, toStore } = lab.scoreFor(attempt);
  if (!toStore) return score;
  const key = signingKey();
  if (!key) return score; // Shown, but stored only once the key is set.
  const version = lab.scoringVersionOf?.(attempt) ?? lab.scoringVersion;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_lab_score", {
    p_attempt_id: attempt.attemptId,
    p_scoring_version: version,
    p_score_text: toStore,
    p_key_id: key.id,
    p_signature: signScore(key, attempt.attemptId, version, toStore),
  });
  if (error || !data) return score;
  return lab.stored({ total: Number(data.total), areas: data.areas, scoringVersion: version }) ?? score;
}
