"use server";

import { isUuid } from "@/lib/classes";
import { RELOAD, describe, type DbError } from "@/lib/db-errors";
import { loadGrade, loadGraderStudent, type GraderGrade, type GraderStudent } from "@/lib/grader-data";
import { periodZipData, teacherCopyData, type CopyData, type ZipRow } from "@/lib/hand-in/download";
import { createClient } from "@/lib/supabase/server";

// The grader's saves and loads, run on the server with the teacher's session
// cookie (docs/review/prod-fixes-dec21.md). They used to go straight from the
// browser to the database; on the live site those calls were refused (401)
// while everything the server did for the same teacher worked, so the
// grader now saves the way every other teacher page does.

export type GraderResult<T = null> = { ok: true; value: T } | { ok: false; error: string };

const SAVE_FAILED = "Couldn't save. Check your connection; trying again.";

/** The database's own sentence for a grader refusal, or a plain one. */
function plain(error: DbError): string {
  const own = /^mastery_lab: (.+)$/.exec(error.message);
  if (own && !/not found or not permitted|role required|authentication required/.test(own[1])) {
    return own[1].charAt(0).toUpperCase() + own[1].slice(1) + ".";
  }
  return describe(error) ?? SAVE_FAILED;
}

export type MarkInput = {
  id: string;
  page: number;
  kind: string;
  color: string;
  shape: unknown;
  body: string | null;
  number: number | null;
};

export async function saveHandInMark(versionId: string, m: MarkInput): Promise<GraderResult> {
  if (!isUuid(versionId) || !isUuid(m.id)) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_hand_in_mark", {
    p_version_id: versionId,
    p_id: m.id,
    p_page: m.page,
    p_kind: m.kind,
    p_color: m.color,
    p_shape: m.shape,
    p_body: m.body,
    p_number: m.number,
  });
  return error ? { ok: false, error: plain(error) } : { ok: true, value: null };
}

export async function removeHandInMark(id: string): Promise<GraderResult> {
  if (!isUuid(id)) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_hand_in_mark", { p_id: id });
  return error ? { ok: false, error: plain(error) } : { ok: true, value: null };
}

/**
 * Saves a score, unless someone else saved it since: then nothing is saved,
 * and `changed` is the score as it is now. `was`: the version it's kept with,
 * and when it was last saved as far as this window knows. The look and the save
 * are two steps, so two saves in the same moment can still pass each other.
 */
export async function saveHandInGrade(
  versionId: string,
  rubricPoints: (number | null)[],
  rowComments: string[],
  total: number | null,
  note: string,
  was: { root: string; at: string | null },
): Promise<GraderResult<{ gradedAt: string | null; /** Grading again isn't finished: the earlier score still stands. */ waiting: boolean; updatedAt: string | null } | { changed: GraderGrade | null }>> {
  if (!isUuid(versionId) || !isUuid(was?.root)) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  let now: GraderGrade | null;
  try {
    now = await loadGrade(supabase, was.root);
  } catch {
    return { ok: false, error: SAVE_FAILED };
  }
  if ((now?.updatedAt ?? null) !== was.at) return { ok: true, value: { changed: now } };
  const { data, error } = await supabase.rpc("grade_hand_in", {
    p_version_id: versionId,
    p_rubric_points: rubricPoints,
    p_row_comments: rowComments,
    p_total: total,
    p_note: note,
  });
  if (error) return { ok: false, error: plain(error) };
  const saved = data as { graded_at: string | null; updated_at: string | null; waiting?: boolean };
  return { ok: true, value: { gradedAt: saved.graded_at, waiting: saved.waiting === true, updatedAt: saved.updated_at ?? null } };
}

/** One student's own score instead of their group's; null: the group's again. */
export async function setGroupMemberScore(versionId: string, studentId: string, total: number | null): Promise<GraderResult> {
  if (!isUuid(versionId) || !isUuid(studentId) || (total !== null && typeof total !== "number")) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_group_member_score", { p_version_id: versionId, p_student_id: studentId, p_total: total });
  return error ? { ok: false, error: plain(error) } : { ok: true, value: null };
}

/** One student whose score was kept when the rubric changed: grade them with the new one, or go back to the kept score. */
export async function regradeHandIn(versionId: string, again: boolean): Promise<GraderResult> {
  if (!isUuid(versionId)) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("regrade_hand_in", { p_version_id: versionId, p_again: again });
  return error ? { ok: false, error: plain(error) } : { ok: true, value: null };
}

export async function saveTeacherComment(body: string): Promise<GraderResult<string>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_teacher_comment", { p_body: body });
  if (error || !data) return { ok: false, error: error ? plain(error) : SAVE_FAILED };
  return { ok: true, value: data as string };
}

export async function removeTeacherComment(id: string): Promise<GraderResult> {
  if (!isUuid(id)) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_teacher_comment", { p_id: id });
  return error ? { ok: false, error: plain(error) } : { ok: true, value: null };
}

/** One student's work (the next one, or an earlier version), as the signed-in teacher. */
export async function loadGraderStudentAction(
  assignmentId: string,
  studentId: string,
  versionId?: string | null,
): Promise<GraderStudent | null> {
  if (!isUuid(assignmentId) || !isUuid(studentId) || (versionId && !isUuid(versionId))) return null;
  const supabase = await createClient({ showTestStudent: true });
  return loadGraderStudent(supabase, assignmentId, studentId, versionId);
}

/** The saved score and marks for "Download with comments" (the PDF is made in the browser). */
export async function teacherCopyDataAction(versionId: string): Promise<CopyData | null> {
  if (!isUuid(versionId)) return null;
  try {
    return await teacherCopyData(await createClient({ showTestStudent: true }), versionId);
  } catch {
    return null;
  }
}

/** Everything "Download all (zip)" needs for one period. */
export async function periodZipDataAction(assignmentId: string): Promise<ZipRow[] | null> {
  if (!isUuid(assignmentId)) return null;
  try {
    return await periodZipData(await createClient(), assignmentId);
  } catch {
    return null;
  }
}
