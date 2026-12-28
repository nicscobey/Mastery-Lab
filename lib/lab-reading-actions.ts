"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/classes";
import { NOT_ALLOWED, RELOAD, TRY_AGAIN, explain } from "@/lib/db-errors";
import { getInvestigation } from "@/lib/investigation-attempt-actions";
import { NOTE_MAX, isProofPoints } from "@/lib/labs/investigation/scoring";
import { parseSavedInvestigation, scoreToSign } from "@/lib/labs/investigation/saved";
import { signScore, signingKey } from "@/lib/labs/signing";
import { reportHref } from "@/lib/labs/registry";
import { createClient } from "@/lib/supabase/server";

// A teacher's reading of a lab's written proof (docs/labs/investigation-lab.md
// §6). The whole score is worked out here from the saved log, with the
// teacher's points in it, and signed: the database stores both or neither
// (public.save_lab_reading), and checks that they may grade this student.

export type ReadingSaved = {
  version: number;
  points: number;
  note: string;
  /** The next proof to read, if there's one, and how many are left. */ next: string | null;
  left: number;
};
export type ReadingResult = ReadingSaved | { error: string };

export async function saveLabReading(attemptId: string, activityId: string, version: number, points: number, note: string): Promise<ReadingResult> {
  if (!isUuid(attemptId) || !isUuid(activityId) || !Number.isInteger(version) || version < 0 || typeof note !== "string") return { error: RELOAD };
  if (!isProofPoints(points)) return { error: "Choose how many points the proof earned." };
  const text = note.trim();
  if (text.length > NOTE_MAX) return { error: `The note is too long. Keep it under ${NOTE_MAX} characters.` };
  const found = await getInvestigation(attemptId);
  if ("error" in found) return { error: found.error === "not_student" ? NOT_ALLOWED : TRY_AGAIN };
  const score = scoreToSign(found.attempt, points, text, version + 1);
  const key = signingKey();
  if (!score || !key) return { error: TRY_AGAIN };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_lab_reading", {
    p_attempt_id: attemptId,
    p_version: version,
    p_scoring_version: score.version,
    p_score_text: score.text,
    p_key_id: key.id,
    p_signature: signScore(key, attemptId, score.version, score.text),
  });
  if (error) return { error: explain(error) };
  let saved;
  try {
    saved = parseSavedInvestigation(data).reading;
  } catch {
    saved = null;
  }
  if (!saved) return { error: TRY_AGAIN };
  const rest = await supabase.rpc("proofs_to_read", { p_activity_id: activityId });
  const left = ((rest.data ?? []) as { attempt_id: string }[]).filter((r) => r.attempt_id !== attemptId);
  revalidatePath("/classes", "layout");
  revalidatePath("/labs", "layout");
  revalidatePath("/needs-grading");
  revalidatePath("/");
  return { version: saved.version, points: saved.points, note: saved.note, next: left[0] ? reportHref(found.attempt.labId, left[0].attempt_id) : null, left: left.length };
}
