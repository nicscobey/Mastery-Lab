"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { RELOAD, TRY_AGAIN, explain } from "@/lib/db-errors";
import { newQuestionPath, questionBackPath, questionEditPath, skillPath } from "@/lib/paths";
import { backParam, readBack } from "@/lib/question-types";
import { QUESTION_PICTURES_BUCKET } from "@/lib/question-pictures-data";
import { readRichQuestion, type RichQuestion } from "@/lib/question-rich";
import { questionMade, type SentQuestion } from "@/lib/question-made";
import { madeWith, sentBefore } from "@/lib/sent-before";
import { createClient } from "@/lib/supabase/server";
import { feedbackArgs, feedbackProblem, readChoiceFeedback } from "@/lib/choice-feedback";
import { MAX_CHOICES, MIN_CHOICES } from "@/lib/choice-letters";
import { isGraded, readGradedSpec, type GradedType } from "@/lib/graded-answers";
import { isPlaced, readPlacedSpec, type PlacedType } from "@/lib/placed-answers";
import { BLANKS_LEFT, blankNumbers, blanksProblem, readBlanks } from "@/lib/blanks-answer";

// Every write goes through a database RPC, which checks ownership, question
// state (issued questions are frozen) and the pool rules. These actions
// validate input shape and translate database errors into messages.

export type FormState = { error?: string } | undefined;

/** Skills and their questions show on the class pages (Units tab, skill pages, practice). */
function refresh() {
  revalidatePath("/classes", "layout");
}

/** Its home class, or shared with it (RLS: the teacher's own). */
async function skillInClass(supabase: Awaited<ReturnType<typeof createClient>>, courseId: string, skillId: string) {
  const [home, shared] = await Promise.all([
    supabase.from("learning_objectives").select("id").eq("id", skillId).eq("course_id", courseId).maybeSingle(),
    supabase.from("course_shared_skills").select("course_id").eq("objective_id", skillId).eq("course_id", courseId).maybeSingle(),
  ]);
  return Boolean(home.data || shared.data);
}

/** The class the teacher is working in (posted as "course"), to return to its skill page. */
function readCourse(formData: FormData): string | null {
  const courseId = String(formData.get("course") ?? "");
  return isUuid(courseId) ? courseId : null;
}

// ---------------------------------------------------------------------------
// Objectives
// ---------------------------------------------------------------------------

function readObjective(formData: FormData) {
  const values = {
    code: String(formData.get("code") ?? "").trim(),
    title: String(formData.get("title") ?? "").trim(),
    description: String(formData.get("description") ?? "").trim(),
  };
  let error: string | undefined;
  if (!values.title) error = "Enter a title.";
  else if (values.title.length > 200) error = "Keep the title to 200 characters or fewer.";
  else if (values.code.length > 40) error = "Keep the code to 40 characters or fewer.";
  else if (values.description.length > 2000) error = "Keep the description to 2,000 characters or fewer.";
  return { values, error };
}

export async function saveObjective(
  objectiveId: string | null,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  if (objectiveId !== null && !isUuid(objectiveId)) return { error: RELOAD };
  const { values, error: invalid } = readObjective(formData);
  if (invalid) return { error: invalid };

  const supabase = await createClient();
  const id = objectiveId;
  if (id === null) {
    // A new skill goes in a class (and maybe a unit), from + New or the class choice.
    const courseId = String(formData.get("course") ?? "");
    const unitId = String(formData.get("unit") ?? "") || null;
    if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId))) return { error: "Choose a class." };
    const since = sentBefore(formData);
    const [made] = since ? await madeWith(supabase, "learning_objectives", { course_id: courseId, unit_id: unitId, title: values.title, code: values.code || null, description: values.description || null }, since, "changed_at") : [];
    const { data, error } = made ? { data: made, error: null } : await supabase.rpc("create_objective", {
      p_course_id: courseId,
      p_unit_id: unitId,
      p_code: values.code,
      p_title: values.title,
      p_description: values.description,
    });
    if (error || typeof data !== "string") return { error: error ? explain(error) : TRY_AGAIN };
    refresh();
    redirect(skillPath(courseId, data));
  }
  const courseId = readCourse(formData);
  if (!courseId) return { error: RELOAD };
  const { error } = await supabase.rpc("update_objective", {
    p_objective_id: id,
    p_code: values.code,
    p_title: values.title,
    p_description: values.description,
  });
  if (error) return { error: explain(error) };
  refresh();
  redirect(skillPath(courseId, id));
}

export async function setObjectiveArchived(
  objectiveId: string,
  archived: boolean,
): Promise<FormState> {
  if (!isUuid(objectiveId)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc(archived ? "archive_objective" : "unarchive_objective", {
    p_objective_id: objectiveId,
  });
  if (error) return { error: explain(error) };
  refresh();
  return undefined;
}

// ---------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------

/**
 * Creates (questionId null) or updates a question. The form posts:
 * prompt, choice (2-20, in order), correct (1-based), explanation,
 * objectiveId (the skill to save into), course (the class the teacher is
 * working in), shuffle ("on" when checked) and intent ("draft" or "activate").
 */
/**
 * Shared passages (K5): the form's "passage" (a passage id, or "" for none);
 * undefined when the form has no such field, which leaves it as it is.
 */
function readPassage(formData: FormData): string | null | undefined {
  const v = formData.get("passage");
  if (v === null) return undefined;
  return isUuid(String(v)) ? String(v) : null;
}

/** Partial points off for this question, right after it's saved (a save turns them on); a plain message if that fails. */
async function savePartPoints(supabase: Awaited<ReturnType<typeof createClient>>, id: string, formData: FormData): Promise<string | null> {
  if (formData.get("partPoints") !== "off") return null;
  const { error } = await supabase.rpc("set_question_part_points", { p_question_id: id, p_on: false });
  return error ? `Saved, but partial points are still on: ${explain(error)} Save again to turn them off.` : null;
}

/** Feedback for each answer, right after the question is saved (a save starts it over); a plain message if that fails. */
async function saveFeedback(supabase: Awaited<ReturnType<typeof createClient>>, id: string, formData: FormData): Promise<string | null> {
  const feedback = readChoiceFeedback(formData);
  if (!feedback) return null;
  const { error } = await supabase.rpc("set_question_feedback", feedbackArgs(id, feedback));
  return error ? `Saved, but not the feedback for each answer: ${explain(error)} Save again to add it.` : null;
}

/** Before an edit: takes the question out of a passage it's leaving, so it can also move to another skill. */
async function leavePassage(supabase: Awaited<ReturnType<typeof createClient>>, id: string, wanted: string | null | undefined): Promise<string | null> {
  if (wanted === undefined) return null;
  const { data } = await supabase.from("questions").select("passage_id").eq("id", id).maybeSingle();
  if (!data?.passage_id || data.passage_id === wanted) return null;
  const { error } = await supabase.rpc("set_question_passage", { p_question_id: id, p_passage_id: null });
  return error ? explain(error) : null;
}

/** After a save: puts the question with its passage; a plain message if that fails. */
async function joinPassage(supabase: Awaited<ReturnType<typeof createClient>>, id: string, wanted: string | null | undefined): Promise<string | null> {
  if (!wanted) return null;
  const { error } = await supabase.rpc("set_question_passage", { p_question_id: id, p_passage_id: wanted });
  return error ? `Saved, but not with its passage: ${explain(error)}` : null;
}

/** Saves the rich versions beside the plain ones the question was just saved with; a plain message if that fails. */
async function saveRichQuestion(
  supabase: Awaited<ReturnType<typeof createClient>>,
  id: string,
  rich: RichQuestion | null,
  withChoices: boolean,
): Promise<string | null> {
  if (!rich) return null;
  const { error } = await supabase.rpc("set_question_rich_text", {
    p_question_id: id,
    p_prompt_html: rich.promptHtml,
    p_explanation_html: rich.explanationHtml,
    p_choices_html: withChoices ? rich.choicesHtml : null,
  });
  return error ? `Saved, but not its formatting (math, tables, bold…): ${explain(error)} Save again to add it.` : null;
}

/**
 * Where a saved question goes next: its skill, or the practice or assessment
 * it was opened from ("Add and write another" starts the next one).
 */
function afterSave(formData: FormData, v: { courseId: string; objectiveId: string }, id: string, isNew: boolean): string {
  const back = readBack(formData.get("back"));
  if (!back) return `${skillPath(v.courseId, v.objectiveId)}#q-${id}`;
  // `after` makes it a new address, so the page starts over with an empty question.
  if (formData.get("intent") === "again") return newQuestionPath(v.courseId, v.objectiveId, { type: "choose", back: backParam(back), after: id });
  return questionBackPath(v.courseId, back, isNew ? id : null);
}

export async function saveQuestion(
  questionId: string | null,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const objectiveId = String(formData.get("objectiveId") ?? "");
  const courseId = readCourse(formData);
  // The editor posts rich text (R1b) beside the plain; the plain is worked out
  // again here from the rich, so the two always agree (pictures included).
  const rich = readRichQuestion(formData);
  const prompt = rich ? rich.prompt : String(formData.get("prompt") ?? "").trim();
  const choices = rich?.choices ?? formData.getAll("choice").map((c) => String(c).trim());
  const correct = Number(formData.get("correct"));
  const explanation = rich ? rich.explanation : String(formData.get("explanation") ?? "").trim();
  const activate = formData.get("intent") === "activate" || formData.get("intent") === "again";
  const shuffle = formData.get("shuffle") === "on";
  const isNumber = formData.get("answerType") === "number";
  const isMulti = formData.get("answerType") === "choices";
  const correctSet = readCorrectSet(formData);
  const passage = readPassage(formData);

  if (!isUuid(objectiveId) || !courseId || (questionId !== null && !isUuid(questionId))) {
    return { error: RELOAD };
  }
  if (!prompt) return { error: "Enter the question." };
  if (prompt.length > 5000) return { error: "Keep the question to 5,000 characters or fewer." };
  if (explanation.length > 5000) return { error: "Keep the explanation to 5,000 characters or fewer." };
  if (rich?.problem) return { error: rich.problem };
  if (formData.get("answerType") === "blanks") return saveBlanksQuestion(questionId, { objectiveId, courseId, prompt, explanation, activate, rich }, formData);
  if (blankNumbers(prompt).length) return { error: BLANKS_LEFT };
  const type = formData.get("answerType");
  if (typeof type === "string" && (isGraded(type) || isPlaced(type))) return saveSpecQuestion(type, questionId, { objectiveId, courseId, prompt, explanation, activate, rich }, formData);
  if (isNumber) return saveNumberQuestion(questionId, { objectiveId, courseId, prompt, explanation, activate, rich }, formData);
  if (choices.length < MIN_CHOICES || choices.length > MAX_CHOICES) return { error: `A question needs ${MIN_CHOICES} to ${MAX_CHOICES} answer choices.` };
  if (choices.some((c) => !c)) return { error: "Fill in every answer choice, or remove the empty ones." };
  if (choices.some((c) => c.length > 1000)) return { error: "Keep each answer choice to 1,000 characters or fewer." };
  if (isMulti) {
    if (!correctSet.length) return { error: "Tick at least one right answer." };
    if (correctSet.some((p) => p > choices.length)) return { error: RELOAD };
  } else if (!Number.isInteger(correct) || correct < 1 || correct > choices.length) {
    return { error: "Mark the correct answer." };
  }
  const tooLong = feedbackProblem(readChoiceFeedback(formData));
  if (tooLong) return { error: tooLong };

  const supabase = await createClient();
  const made = questionId === null ? await alreadyMade(supabase, formData, objectiveId, { prompt, explanation, type: isMulti ? "choices" : "choice", choices, correct: isMulti ? correctSet : [correct] }) : null;
  let id = questionId;
  if (id === null) {
    const { data, error } = made
      ? { data: made, error: null }
      : isMulti
      ? await supabase.rpc("create_choices_question", {
          p_objective_id: objectiveId,
          p_prompt: prompt,
          p_choices: choices,
          p_correct: correctSet,
          p_explanation: explanation,
          p_shuffle_choices: shuffle,
        })
      : await supabase.rpc("create_question", {
          p_objective_id: objectiveId,
          p_prompt: prompt,
          p_choices: choices,
          p_correct_index: correct,
          p_explanation: explanation,
          p_shuffle_choices: shuffle,
        });
    if (error || typeof data !== "string") return { error: error ? explain(error) : TRY_AGAIN };
    id = data;
    await picturesOrEdit(supabase, id, { courseId, objectiveId }, formData);
  } else {
    const { data: before } = await supabase
      .from("questions")
      .select("objective_id")
      .eq("id", id)
      .maybeSingle();
    // A question moves only to another skill in the same class (phase 3 plan, decision 4).
    if (before && before.objective_id !== objectiveId && !(await skillInClass(supabase, courseId, objectiveId))) {
      return { error: "A question can only move to another skill in this class." };
    }
    const leaving = await leavePassage(supabase, id, passage);
    if (leaving) return { error: leaving };
    const { error } = isMulti
      ? await supabase.rpc("update_choices_question", {
          p_question_id: id,
          p_objective_id: objectiveId,
          p_prompt: prompt,
          p_choices: choices,
          p_correct: correctSet,
          p_explanation: explanation,
          p_shuffle_choices: shuffle,
        })
      : await supabase.rpc("update_question", {
          p_question_id: id,
          p_objective_id: objectiveId,
          p_prompt: prompt,
          p_choices: choices,
          p_correct_index: correct,
          p_explanation: explanation,
          p_shuffle_choices: shuffle,
        });
    if (error) return { error: explain(error) };
    const problem = await savePictures(supabase, id, formData);
    if (problem) {
      refresh();
      return { error: `Saved, but not its pictures: ${problem}` };
    }
  }

  const richProblem = (await saveRichQuestion(supabase, id, rich, !isNumber)) ?? (await savePartPoints(supabase, id, formData)) ?? (await saveFeedback(supabase, id, formData)) ?? (await joinPassage(supabase, id, passage));
  if (richProblem) {
    refresh();
    return { error: richProblem };
  }

  if (activate) {
    const { data: current } = await supabase.from("questions").select("status").eq("id", id).maybeSingle();
    if (current?.status === "draft") {
      const { error } = await supabase.rpc("activate_question", { p_question_id: id });
      if (error) {
        refresh();
        return { error: `Saved as a draft, but it couldn't be activated: ${explain(error)}` };
      }
    }
  }

  refresh();
  redirect(afterSave(formData, { courseId, objectiveId }, id, questionId === null));
}

/** All that apply: the right choices' positions (1-based), posted as "1,3,4"; anything unreadable is dropped. */
function readCorrectSet(formData: FormData): number[] {
  const raw = String(formData.get("correctSet") ?? "");
  const all = raw.split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n >= 1 && n <= MAX_CHOICES);
  return [...new Set(all)].sort((a, b) => a - b);
}

/** The Fill in the blanks half of saveQuestion (K3): the blanks come as JSON in "blanks", in order. */
async function saveBlanksQuestion(
  questionId: string | null,
  v: { objectiveId: string; courseId: string; prompt: string; explanation: string; activate: boolean; rich: RichQuestion | null },
  formData: FormData,
): Promise<FormState> {
  const blanks = readBlanks(formData);
  const problem = blanksProblem(v.prompt, blanks);
  if (problem) return { error: problem };
  const supabase = await createClient();
  let id = questionId;
  if (id === null) {
    const made = await alreadyMade(supabase, formData, v.objectiveId, { prompt: v.prompt, explanation: v.explanation, type: "blanks", key: blanks });
    const { data, error } = made ? { data: made, error: null } : await supabase.rpc("create_blanks_question", {
      p_objective_id: v.objectiveId,
      p_prompt: v.prompt,
      p_blanks: blanks,
      p_explanation: v.explanation,
    });
    if (error || typeof data !== "string") return { error: error ? explain(error) : TRY_AGAIN };
    id = data;
    await picturesOrEdit(supabase, id, v, formData);
  } else {
    const { data: before } = await supabase.from("questions").select("objective_id").eq("id", id).maybeSingle();
    if (before && before.objective_id !== v.objectiveId && !(await skillInClass(supabase, v.courseId, v.objectiveId))) {
      return { error: "A question can only move to another skill in this class." };
    }
    const leaving = await leavePassage(supabase, id, readPassage(formData));
    if (leaving) return { error: leaving };
    const { error } = await supabase.rpc("update_blanks_question", {
      p_question_id: id,
      p_objective_id: v.objectiveId,
      p_prompt: v.prompt,
      p_blanks: blanks,
      p_explanation: v.explanation,
    });
    if (error) return { error: explain(error) };
    const pictureProblem = await savePictures(supabase, id, formData);
    if (pictureProblem) {
      refresh();
      return { error: `Saved, but not its pictures: ${pictureProblem}` };
    }
  }
  const richProblem = (await saveRichQuestion(supabase, id, v.rich, false)) ?? (await savePartPoints(supabase, id, formData)) ?? (await joinPassage(supabase, id, readPassage(formData)));
  if (richProblem) {
    refresh();
    return { error: richProblem };
  }
  if (v.activate) {
    const { data: current } = await supabase.from("questions").select("status").eq("id", id).maybeSingle();
    if (current?.status === "draft") {
      const { error } = await supabase.rpc("activate_question", { p_question_id: id });
      if (error) {
        refresh();
        return { error: `Saved as a draft, but it couldn't be activated: ${explain(error)}` };
      }
    }
  }
  refresh();
  redirect(afterSave(formData, v, id, questionId === null));
}

/** The Number half of saveQuestion: the key comes as JSON in "number" (empty until the editor's fields are complete). */
async function saveNumberQuestion(
  questionId: string | null,
  v: { objectiveId: string; courseId: string; prompt: string; explanation: string; activate: boolean; rich: RichQuestion | null },
  formData: FormData,
): Promise<FormState> {
  const raw = String(formData.get("number") ?? "");
  let spec: unknown = null;
  try {
    spec = raw ? JSON.parse(raw) : null;
  } catch {
    spec = null;
  }
  if (!spec || typeof spec !== "object") return { error: "Finish the number answer: the line under it says what's missing." };
  const supabase = await createClient();
  let id = questionId;
  if (id === null) {
    const made = await alreadyMade(supabase, formData, v.objectiveId, { prompt: v.prompt, explanation: v.explanation, type: "number", key: spec });
    const { data, error } = made ? { data: made, error: null } : await supabase.rpc("create_number_question", {
      p_objective_id: v.objectiveId,
      p_prompt: v.prompt,
      p_number: spec,
      p_explanation: v.explanation,
    });
    if (error || typeof data !== "string") return { error: error ? explain(error) : TRY_AGAIN };
    id = data;
    await picturesOrEdit(supabase, id, v, formData);
  } else {
    const { data: before } = await supabase.from("questions").select("objective_id").eq("id", id).maybeSingle();
    if (before && before.objective_id !== v.objectiveId && !(await skillInClass(supabase, v.courseId, v.objectiveId))) {
      return { error: "A question can only move to another skill in this class." };
    }
    const leaving = await leavePassage(supabase, id, readPassage(formData));
    if (leaving) return { error: leaving };
    const { error } = await supabase.rpc("update_number_question", {
      p_question_id: id,
      p_objective_id: v.objectiveId,
      p_prompt: v.prompt,
      p_number: spec,
      p_explanation: v.explanation,
    });
    if (error) return { error: explain(error) };
    const problem = await savePictures(supabase, id, formData);
    if (problem) {
      refresh();
      return { error: `Saved, but not its pictures: ${problem}` };
    }
  }
  const richProblem = (await saveRichQuestion(supabase, id, v.rich, false)) ?? (await joinPassage(supabase, id, readPassage(formData)));
  if (richProblem) {
    refresh();
    return { error: richProblem };
  }
  if (v.activate) {
    const { data: current } = await supabase.from("questions").select("status").eq("id", id).maybeSingle();
    if (current?.status === "draft") {
      const { error } = await supabase.rpc("activate_question", { p_question_id: id });
      if (error) {
        refresh();
        return { error: `Saved as a draft, but it couldn't be activated: ${explain(error)}` };
      }
    }
  }
  refresh();
  redirect(afterSave(formData, v, id, questionId === null));
}

/** A question the teacher grades, or one with things to place: its settings come as JSON in "spec". */
async function saveSpecQuestion(
  type: GradedType | PlacedType,
  questionId: string | null,
  v: { objectiveId: string; courseId: string; prompt: string; explanation: string; activate: boolean; rich: RichQuestion | null },
  formData: FormData,
): Promise<FormState> {
  const spec = isPlaced(type) ? readPlacedSpec(type, formData.get("spec")) : readGradedSpec(type, formData.get("spec"));
  if (typeof spec === "string") return { error: spec };
  const supabase = await createClient();
  let id = questionId;
  if (id === null) {
    const made = await alreadyMade(supabase, formData, v.objectiveId, { prompt: v.prompt, explanation: v.explanation, type, key: spec });
    const { data, error } = made ? { data: made, error: null } : await supabase.rpc("create_spec_question", {
      p_objective_id: v.objectiveId,
      p_type: type,
      p_prompt: v.prompt,
      p_spec: spec,
      p_explanation: v.explanation,
    });
    if (error || typeof data !== "string") return { error: error ? explain(error) : TRY_AGAIN };
    id = data;
    await picturesOrEdit(supabase, id, v, formData);
  } else {
    const { data: before } = await supabase.from("questions").select("objective_id").eq("id", id).maybeSingle();
    if (before && before.objective_id !== v.objectiveId && !(await skillInClass(supabase, v.courseId, v.objectiveId))) {
      return { error: "A question can only move to another skill in this class." };
    }
    const leaving = await leavePassage(supabase, id, readPassage(formData));
    if (leaving) return { error: leaving };
    const { error } = await supabase.rpc("update_spec_question", {
      p_question_id: id,
      p_objective_id: v.objectiveId,
      p_type: type,
      p_prompt: v.prompt,
      p_spec: spec,
      p_explanation: v.explanation,
    });
    if (error) return { error: explain(error) };
    const problem = await savePictures(supabase, id, formData);
    if (problem) {
      refresh();
      return { error: `Saved, but not its pictures: ${problem}` };
    }
  }
  const richProblem = (await saveRichQuestion(supabase, id, v.rich, false)) ?? (await savePartPoints(supabase, id, formData)) ?? (await joinPassage(supabase, id, readPassage(formData)));
  if (richProblem) {
    refresh();
    return { error: richProblem };
  }
  if (v.activate) {
    const { data: current } = await supabase.from("questions").select("status").eq("id", id).maybeSingle();
    if (current?.status === "draft") {
      const { error } = await supabase.rpc("activate_question", { p_question_id: id });
      if (error) {
        refresh();
        return { error: `Saved as a draft, but it couldn't be activated: ${explain(error)}` };
      }
    }
  }
  refresh();
  redirect(afterSave(formData, v, id, questionId === null));
}

/**
 * Sets the question's pictures to those the editor posted in "pictures"
 * (JSON: [{id, path, width, height, alt}]), then removes the files nothing
 * uses any more. A form without picture tools posts no "pictures": nothing
 * changes. The problem in words, or null.
 */
async function savePictures(supabase: Awaited<ReturnType<typeof createClient>>, id: string, formData: FormData): Promise<string | null> {
  const raw = formData.get("pictures");
  if (raw === null) return null;
  let list: unknown;
  try {
    list = JSON.parse(String(raw));
  } catch {
    return RELOAD;
  }
  if (!Array.isArray(list) || list.length > 20) return "A question can have up to 20 pictures.";
  const { data, error } = await supabase.rpc("set_question_pictures", { p_question_id: id, p_pictures: list });
  if (error) return explain(error);
  const unused = Array.isArray(data) ? (data as string[]) : [];
  // Best effort: a file left behind only takes up room.
  if (unused.length) await supabase.storage.from(QUESTION_PICTURES_BUCKET).remove(unused);
  return null;
}

/** The question a first try already made, when its answer got lost and this is Try again (lib/sent-before.ts). */
async function alreadyMade(supabase: Awaited<ReturnType<typeof createClient>>, formData: FormData, objectiveId: string, sent: SentQuestion): Promise<string | null> {
  const since = sentBefore(formData);
  return since ? ((await questionMade(supabase, since, sent, objectiveId))[0] ?? null) : null;
}

/** A new question saved without its pictures opens in the editor saying so, so saving again doesn't make a second copy. */
async function picturesOrEdit(
  supabase: Awaited<ReturnType<typeof createClient>>,
  id: string,
  v: { courseId: string; objectiveId: string },
  formData: FormData,
) {
  if (!(await savePictures(supabase, id, formData))) return;
  refresh();
  redirect(`${questionEditPath(v.courseId, v.objectiveId, id)}?pictures=failed`);
}

type QuestionOp = "activate" | "archive" | "reactivate" | "delete" | "duplicate";

const rpcFor: Record<QuestionOp, string> = {
  activate: "activate_question",
  archive: "archive_question",
  reactivate: "reactivate_question",
  delete: "delete_question",
  duplicate: "duplicate_question",
};

/** Status changes, deletion and duplication of a single question, from a skill in one class. */
export async function questionAction(
  op: QuestionOp,
  questionId: string,
  objectiveId: string,
  courseId: string,
): Promise<FormState> {
  if (!(op in rpcFor) || !isUuid(questionId) || !isUuid(objectiveId) || !isUuid(courseId)) {
    return { error: RELOAD };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(rpcFor[op], { p_question_id: questionId });
  if (error) return { error: explain(error) };

  refresh();
  if (op === "duplicate" && typeof data === "string") {
    redirect(questionEditPath(courseId, objectiveId, data));
  }
  return undefined;
}
