"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";
import type { VideoResult } from "@/lib/video-actions";
import type { NumberSpec } from "@/lib/number-answer";
import type { QuestionKind } from "@/lib/video-questions";
import { choicePlainFromRich, plainFromRich } from "@/lib/question-rich";
import { sanitizeRich } from "@/lib/rich-text-levels";
import { MAX_CHOICES } from "@/lib/choice-letters";
import { QUESTION_PICTURES_BUCKET } from "@/lib/question-pictures-data";

// Questions on a video's timeline (docs/unit-videos-design.md, V2). Every
// write is an RPC that checks the video is the teacher's. Once students have
// answered, changes that would change their scores wait as "not applied
// yet" until applyVideoChanges (migrations 20270106120000, 20270107120000).

const invalid: VideoResult = { error: "Something on this page is out of date. Reload the page and try again.", retry: false };

function plain(error: { code?: string; message: string }): { error: string; retry: boolean } {
  if (error.code === "42501") return { error: "You don't have permission to do that. Reload the page and try again.", retry: false };
  const m = /^mastery_lab: (.+)$/.exec(error.message);
  if (m && ["22023", "23514", "23505", "P0001"].includes(error.code ?? "")) {
    return { error: m[1].charAt(0).toUpperCase() + m[1].slice(1) + ".", retry: false };
  }
  return { error: "Couldn't save. Check your connection.", retry: true };
}

const refresh = (courseId: string) => {
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/");
};

export type QuestionFields = {
  prompt?: string;
  choices?: string[];
  /** 0-based here; the database counts from 1. */
  correctIndex?: number;
  /** A number question's key (checked again by the database). */
  number?: NumberSpec;
  points?: number;
  graded?: boolean;
  objectiveId?: string | null;
  rewatchFrom?: number | null;
  feedback?: string;
  /**
   * The editor's rich text (R1b). When promptHtml is given, the plain prompt,
   * feedback and choices are worked out from the rich ones here (whatever
   * plain text came with them is ignored), and the rich text is saved after
   * the question: prompt and feedback together, choices for a choice question.
   */
  promptHtml?: string;
  feedbackHtml?: string;
  choicesHtml?: string[];
  /**
   * The pictures the text uses, as the editor's uploads give them (P1's
   * shape). Saved after the text; undefined: the pictures don't change.
   */
  pictures?: SavedPicture[];
};

export type SavedPicture = { id: string; path: string; width: number; height: number; alt: string };

type Rich = { prompt: string; feedback: string; choices: string[] | null };

/** Sanitizes the rich text and fills in the plain fields from it; null when something is too long or the wrong shape. */
function withRich(f: QuestionFields): { fields: QuestionFields; rich: Rich | null } | null {
  if (!f || typeof f !== "object" || f.promptHtml === undefined) return { fields: f, rich: null };
  if (typeof f.promptHtml !== "string" || (f.feedbackHtml !== undefined && typeof f.feedbackHtml !== "string")) return null;
  if (f.choicesHtml !== undefined && (!Array.isArray(f.choicesHtml) || f.choicesHtml.length > MAX_CHOICES || f.choicesHtml.some((c) => typeof c !== "string"))) return null;
  const prompt = sanitizeRich(f.promptHtml, "question");
  const feedback = sanitizeRich(f.feedbackHtml ?? "", "question");
  const choices = f.choicesHtml ? f.choicesHtml.map((c) => sanitizeRich(c, "short")) : null;
  if (prompt.length > 50_000 || feedback.length > 20_000 || choices?.some((c) => c.length > 5000)) return null;
  const fields: QuestionFields = { ...f, prompt: plainFromRich(prompt).trim(), feedback: plainFromRich(feedback).trim() };
  if (choices) fields.choices = choices.map((c) => choicePlainFromRich(c));
  delete fields.promptHtml;
  delete fields.feedbackHtml;
  delete fields.choicesHtml;
  return { fields, rich: { prompt, feedback, choices } };
}

const tooLong: VideoResult = {
  error: "Something here is too long to save: the question (5,000 letters), a choice (1,000) or the feedback (2,000). Shorten it and save again.",
  retry: false,
};

/** Saves the formatting after the words; a failure keeps the words and says so. */
async function saveRich(supabase: Awaited<ReturnType<typeof createClient>>, questionId: string, rich: Rich): Promise<string | null> {
  const { error } = await supabase.rpc("set_video_question_rich_text", {
    p_question_id: questionId,
    p_prompt_html: rich.prompt,
    p_feedback_html: rich.feedback,
    p_choices_html: rich.choices,
  });
  if (!error) return null;
  const why = plain(error).error;
  return `Saved, but not its formatting (math, tables, bold…): ${why} Save again to add it.`;
}

/** The pictures' shape (the database checks each file, size and marker). */
function picturesOk(v: unknown): v is SavedPicture[] {
  return (
    Array.isArray(v) &&
    v.length <= 20 &&
    v.every(
      (p) =>
        p &&
        typeof p === "object" &&
        isUuid((p as SavedPicture).id) &&
        typeof (p as SavedPicture).path === "string" &&
        (p as SavedPicture).path.length <= 200 &&
        Number.isInteger((p as SavedPicture).width) &&
        Number.isInteger((p as SavedPicture).height) &&
        typeof (p as SavedPicture).alt === "string" &&
        (p as SavedPicture).alt.length <= 300,
    )
  );
}

/** Saves the question's pictures after its text, then removes files nothing uses any more. The problem in words, or null. */
async function savePictures(supabase: Awaited<ReturnType<typeof createClient>>, questionId: string, pictures: SavedPicture[] | undefined): Promise<string | null> {
  if (pictures === undefined) return null;
  const { data, error } = await supabase.rpc("set_video_question_pictures", { p_question_id: questionId, p_pictures: pictures });
  if (error) return `Saved, but not its pictures: ${plain(error).error} Save again to add them.`;
  const unused = Array.isArray(data) ? (data as string[]) : [];
  // Best effort: a file left behind only takes up room.
  if (unused.length) await supabase.storage.from(QUESTION_PICTURES_BUCKET).remove(unused);
  return null;
}

const isSecond = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 86400;

/** The key's shape (the database checks the numbers themselves). */
function isNumberSpec(v: unknown): v is NumberSpec {
  if (!v || typeof v !== "object") return false;
  const n = v as Record<string, unknown>;
  const text = (x: unknown) => x === undefined || x === null || (typeof x === "string" && x.length <= 100);
  return (
    Array.isArray(n.answers) &&
    n.answers.length >= 1 &&
    n.answers.length <= 10 &&
    n.answers.every((a) => a && typeof a === "object" && typeof (a as Record<string, unknown>).kind === "string" && ["written", "tolerance", "low", "high"].every((k) => text((a as Record<string, unknown>)[k]))) &&
    (n.sig_figs === null || n.sig_figs === undefined || (Number.isInteger(n.sig_figs) && (n.sig_figs as number) >= 1 && (n.sig_figs as number) <= 15)) &&
    text(n.unit) &&
    (n.unit_aliases === undefined || (Array.isArray(n.unit_aliases) && n.unit_aliases.length <= 10 && n.unit_aliases.every((x) => typeof x === "string" && x.length <= 30)))
  );
}

/** Checks and renames the fields for the RPC; null when something isn't right. */
function toRpc(f: QuestionFields): Record<string, unknown> | null {
  if (!f || typeof f !== "object") return null;
  const out: Record<string, unknown> = {};
  if (f.prompt !== undefined) {
    if (typeof f.prompt !== "string" || f.prompt.length > 5000) return null;
    out.prompt = f.prompt;
  }
  if (f.choices !== undefined) {
    if (!Array.isArray(f.choices) || f.choices.length > MAX_CHOICES || f.choices.some((c) => typeof c !== "string" || c.length > 1000)) return null;
    out.choices = f.choices;
  }
  if (f.correctIndex !== undefined) {
    if (!Number.isInteger(f.correctIndex) || f.correctIndex < 0 || f.correctIndex > 5) return null;
    out.correct_index = f.correctIndex + 1;
  }
  if (f.number !== undefined) {
    if (!isNumberSpec(f.number)) return null;
    out.number = f.number;
  }
  if (f.points !== undefined) {
    if (typeof f.points !== "number" || !Number.isFinite(f.points)) return null;
    out.points = Math.round(f.points * 100) / 100;
  }
  if (f.graded !== undefined) {
    if (typeof f.graded !== "boolean") return null;
    out.graded = f.graded;
  }
  if (f.objectiveId !== undefined) {
    if (f.objectiveId !== null && !isUuid(f.objectiveId)) return null;
    out.objective_id = f.objectiveId;
  }
  if (f.rewatchFrom !== undefined) {
    if (f.rewatchFrom !== null && !isSecond(f.rewatchFrom)) return null;
    out.rewatch_from = f.rewatchFrom;
  }
  if (f.feedback !== undefined) {
    if (typeof f.feedback !== "string" || f.feedback.length > 2000) return null;
    out.feedback = f.feedback;
  }
  return out;
}

/** "+ Add question at 4:05". Returns the new question's id. */
export async function addVideoQuestion(
  courseId: string,
  videoId: string,
  kind: QuestionKind,
  at: number,
  fields: QuestionFields,
): Promise<VideoResult & { id?: string }> {
  await requireTeacher();
  const r = withRich(fields);
  if (fields?.promptHtml !== undefined && !r) return tooLong;
  const rpc = r && toRpc(r.fields);
  if (!isUuid(courseId) || !isUuid(videoId) || (kind !== "choice" && kind !== "reflection" && kind !== "number") || !isSecond(at) || !rpc) return r?.rich ? tooLong : invalid;
  if (fields.pictures !== undefined && !picturesOk(fields.pictures)) return invalid;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_video_question", { p_video_id: videoId, p_kind: kind, p_at: at, p_fields: rpc });
  if (error) return plain(error);
  const richError = r.rich ? await saveRich(supabase, data as string, r.rich) : null;
  const pictureError = await savePictures(supabase, data as string, fields.pictures);
  refresh(courseId);
  // The question is there either way: the editor opens on it, and the toast says what didn't save.
  return { ok: true, id: data as string, message: pictureError ?? richError ?? "Question added" };
}

export async function updateVideoQuestion(courseId: string, questionId: string, fields: QuestionFields): Promise<VideoResult> {
  await requireTeacher();
  const r = withRich(fields);
  if (fields?.promptHtml !== undefined && !r) return tooLong;
  const rpc = r && toRpc(r.fields);
  if (!isUuid(courseId) || !isUuid(questionId) || !rpc || Object.keys(rpc).length === 0) return r?.rich ? tooLong : invalid;
  if (fields.pictures !== undefined && !picturesOk(fields.pictures)) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_video_question", { p_question_id: questionId, p_fields: rpc });
  if (error) return plain(error);
  const richError = r.rich ? await saveRich(supabase, questionId, r.rich) : null;
  const pictureError = await savePictures(supabase, questionId, fields.pictures);
  refresh(courseId);
  if (richError || pictureError) return { error: (richError ?? pictureError)!, retry: true };
  return { ok: true };
}

/** Drag or arrow keys on the timeline. Never changes a score. */
export async function moveVideoQuestion(courseId: string, questionId: string, at: number): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(questionId) || !isSecond(at)) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("move_video_question", { p_question_id: questionId, p_at: at });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

export async function removeVideoQuestion(courseId: string, questionId: string): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(questionId)) return invalid;
  const supabase = await createClient();
  // Its picture files, to remove once it's gone (the bucket keeps any another question uses).
  const { data: files } = await supabase.rpc("video_question_picture_files", { p_question_id: questionId });
  const { error } = await supabase.rpc("remove_video_question", { p_question_id: questionId });
  if (error) return plain(error);
  const paths = Array.isArray(files) ? (files as string[]) : [];
  // Best effort: a file left behind only takes up room.
  if (paths.length) await supabase.storage.from(QUESTION_PICTURES_BUCKET).remove(paths);
  refresh(courseId);
  return { ok: true, message: "Question removed" };
}

/** "Pick from question bank": copies of the ticked questions at one time. */
export async function addVideoQuestionsFromBank(
  courseId: string,
  videoId: string,
  questionIds: string[],
  at: number,
): Promise<VideoResult & { ids?: string[] }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(videoId) || !isSecond(at) || !Array.isArray(questionIds) || questionIds.length === 0 || questionIds.length > 20 || !questionIds.every(isUuid)) {
    return invalid;
  }
  const supabase = await createClient();
  const ids: string[] = [];
  for (const id of questionIds) {
    const { data, error } = await supabase.rpc("add_video_question_from_bank", { p_video_id: videoId, p_question_id: id, p_at: at });
    if (error) {
      refresh(courseId);
      return { ...plain(error), ids };
    }
    ids.push(data as string);
  }
  refresh(courseId);
  return { ok: true, ids, message: ids.length === 1 ? "Question added" : `${ids.length} questions added` };
}

/** "Save to question bank" (under its own skill, or the one chosen). */
export async function saveVideoQuestionToBank(courseId: string, questionId: string, objectiveId: string | null): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(questionId) || (objectiveId !== null && !isUuid(objectiveId))) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_video_question_to_bank", { p_question_id: questionId, p_objective_id: objectiveId });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true, message: "Saved to the question bank" };
}

/** The video's gradebook category (null = Not graded). */
export async function setVideoCategory(courseId: string, activityId: string, categoryId: string | null): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(activityId) || (categoryId !== null && !isUuid(categoryId))) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_item_category", { p_activity_id: activityId, p_category_id: categoryId });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

/** A student's extra tries on every question of this video (in their period). */
export async function setVideoStudentExtraTries(courseId: string, assignmentId: string, studentId: string, extra: number): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(assignmentId) || !isUuid(studentId) || !Number.isInteger(extra)) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_video_student_extra_tries", { p_assignment_id: assignmentId, p_student_id: studentId, p_extra: extra });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true, message: extra === 0 ? "Extra tries removed" : `${extra} extra ${extra === 1 ? "try" : "tries"} on each question` };
}

// ---------------------------------------------------------------------------
// V3: changes waiting to be applied, excuse, links that stopped working
// (migration 20270107120000).

/** Apply every change waiting on the video; students' scores follow. */
export async function applyVideoChanges(courseId: string, videoId: string): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(videoId)) return invalid;
  const supabase = await createClient();
  const { data: before, error: readError } = await supabase.rpc("video_pending_of", { p_video_id: videoId });
  if (readError) return plain(readError);
  const { error } = await supabase.rpc("apply_video_changes", { p_video_id: videoId });
  if (error) return plain(error);
  refresh(courseId);
  const n = Number((before as { students?: number } | null)?.students ?? 0);
  return { ok: true, message: n ? `Applied. ${n} ${n === 1 ? "score" : "scores"} changed.` : "Applied." };
}

/** Drop every change waiting on the video. */
export async function undoVideoChanges(courseId: string, videoId: string): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(videoId)) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("undo_video_changes", { p_video_id: videoId });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true, message: "Changes undone" };
}

/** Excuse one student from this video (no grade, not Missing), or not. */
export async function setVideoStudentExcused(courseId: string, assignmentId: string, studentId: string, excused: boolean): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(assignmentId) || !isUuid(studentId) || typeof excused !== "boolean") return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_video_student_excused", { p_assignment_id: assignmentId, p_student_id: studentId, p_excused: excused });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true, message: excused ? "Excused" : "No longer excused" };
}

/** "Excuse it": everyone who hasn't finished is excused (earned scores stay), or undo that. */
export async function setVideoExcused(courseId: string, videoId: string, excused: boolean): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(videoId) || typeof excused !== "boolean") return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_video_excused", { p_video_id: videoId, p_excused: excused });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true, message: excused ? "Excused for everyone who hadn't finished" : "No longer excused" };
}

/** The teacher checked the link: it plays now. */
export async function clearVideoProblem(courseId: string, videoId: string): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(videoId)) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("clear_video_problem", { p_video_id: videoId });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true, message: "Marked as working" };
}
