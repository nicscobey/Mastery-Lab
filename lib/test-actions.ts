"use server";

import { BLANKS_LEFT, blankNumbers, blanksProblem, readBlanks } from "@/lib/blanks-answer";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { RELOAD, TRY_AGAIN, explain } from "@/lib/db-errors";
import { classUnitsPath } from "@/lib/paths";
import { justNow, madeBefore, sentBefore } from "@/lib/sent-before";
import { createClient } from "@/lib/supabase/server";
import { readRichQuestion } from "@/lib/question-rich";
import { sameGrade, type Grade } from "@/lib/test-grading";
import { keepNewerItems } from "@/lib/keep-newer";
import { itemsPayload, pointsProblem, readItems, type BuilderItem } from "@/lib/test-rules";
import { isGraded, readGradedSpec } from "@/lib/graded-answers";
import { isPlaced, readPlacedSpec } from "@/lib/placed-answers";
import { feedbackArgs, feedbackProblem, readChoiceFeedback } from "@/lib/choice-feedback";
import { MAX_CHOICES, MIN_CHOICES } from "@/lib/choice-letters";

// Tests in a class (docs/redesign-phase-8-plan.md, 8a): their questions
// (picked, random blocks, written here), archiving, removing and the
// teacher's controls on periods and students. Making a draft, its settings
// and assigning are in lib/assessment-actions.ts (the assessment page). Every rule (the teacher's own class,
// skills in this class, questions locked once a student has started) is
// enforced by the database RPCs; these check the shape of the input and turn
// errors into sentences.

export type TestFormState = { error?: string; saved?: boolean; question?: { id: string; prompt: string; points: number } } | undefined;

const invalid = { error: RELOAD };

/** Everything under the class, Home, and the students' pages. */
function refresh(courseId: string) {
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/classes", "layout");
  revalidatePath("/");
}

async function rpc(fn: string, args: Record<string, unknown>) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  return { data, error: error ? explain(error) : null };
}

/** Replaces the test's questions (picked questions and random blocks, in order). */
export async function saveTestItems(courseId: string, testId: string, items: unknown, was: unknown): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(testId)) return invalid;
  const checked = readItems(items, isUuid);
  const known = readItems(was, isUuid);
  if (!checked || !known) return invalid;
  const supabase = await createClient();
  const { data, error: unread } = await supabase.from("assessment_items").select("kind, question_id, objective_id, draw_count, points").eq("assessment_id", testId).order("position");
  if (unread) return { error: explain(unread) };
  const now: BuilderItem[] = data.map((i) =>
    i.kind === "question"
      ? { kind: "question", questionId: i.question_id as string, points: Number(i.points) }
      : { kind: "random", objectiveId: i.objective_id as string, count: Number(i.draw_count), points: Number(i.points) },
  );
  const { error } = await rpc("set_test_items", { p_assessment_id: testId, p_items: itemsPayload(keepNewerItems(known, checked, now)) });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

/** The question a first try already wrote in this assessment: in its list, or waiting with changes not saved yet. */
async function questionMade(testId: string, prompt: string): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("questions").select("id").eq("prompt", prompt).gte("created_at", justNow()).order("created_at", { ascending: false });
  const ids = (data ?? []).map((q) => q.id as string);
  if (!ids.length) return null;
  const [{ data: listed }, { data: held }] = await Promise.all([
    supabase.from("assessment_items").select("question_id").eq("assessment_id", testId).in("question_id", ids),
    supabase.from("assessment_question_holds").select("question_id").eq("assessment_id", testId).in("question_id", ids),
  ]);
  const here = new Set([...(listed ?? []), ...(held ?? [])].map((r) => r.question_id as string));
  return ids.find((id) => here.has(id)) ?? null;
}

/**
 * Writes a question here and adds it at the end of the test. "Save to a
 * skill?": only on this test (the default), an existing skill in this class,
 * or a new skill (made first, in the chosen unit). A question saved to a
 * skill stays out of practice until the test has closed in every period.
 * `held`: students can open the test, so the question is made without going
 * on it; it comes back in `question`, for Save changes to add.
 */
export async function writeTestQuestion(courseId: string, testId: string, held: boolean, _previous: TestFormState, formData: FormData): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(testId)) return invalid;
  // The editor posts rich text (R1b); the plain text is worked out from it here.
  const rich = readRichQuestion(formData);
  const prompt = rich ? rich.prompt : String(formData.get("prompt") ?? "").trim();
  const choices = rich?.choices ?? formData.getAll("choice").map((c) => String(c).trim());
  const correct = Number(formData.get("correct"));
  const explanation = rich ? rich.explanation : String(formData.get("explanation") ?? "").trim();
  const points = Number(formData.get("points") || 1);
  const saveTo = String(formData.get("saveTo") ?? "test");
  const isNumber = formData.get("answerType") === "number";
  const isMulti = formData.get("answerType") === "choices";
  const feedback = readChoiceFeedback(formData);
  // Fill in the blanks (K3): the blanks come as JSON in "blanks", in order.
  const isBlanks = formData.get("answerType") === "blanks";
  const blanks = isBlanks ? readBlanks(formData) : null;
  const answerType = String(formData.get("answerType") ?? "");
  // One the teacher grades, or one with things to place: its settings.
  const settings = isGraded(answerType)
    ? { type: answerType, spec: readGradedSpec(answerType, formData.get("spec")) }
    : isPlaced(answerType)
      ? { type: answerType, spec: readPlacedSpec(answerType, formData.get("spec")) }
      : null;
  const correctSet = [...new Set(String(formData.get("correctSet") ?? "").split(",").map((x) => Number(x.trim())))]
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= MAX_CHOICES)
    .sort((a, b) => a - b);
  // A number question's key comes as JSON in "number" (empty until the fields are complete).
  let spec: unknown = null;
  if (isNumber) {
    try {
      spec = JSON.parse(String(formData.get("number") ?? "")) as unknown;
    } catch {
      spec = null;
    }
  }

  if (!prompt) return { error: "Enter the question." };
  if (prompt.length > 5000) return { error: "Keep the question to 5,000 characters or fewer." };
  if (isBlanks) {
    const problem = blanksProblem(prompt, blanks);
    if (problem) return { error: problem };
  } else if (blankNumbers(prompt).length) {
    return { error: BLANKS_LEFT };
  } else if (settings) {
    if (typeof settings.spec === "string") return { error: settings.spec };
  } else if (isNumber) {
    if (!spec || typeof spec !== "object") return { error: "Finish the number answer: the line under it says what's missing." };
  } else {
    if (choices.length < MIN_CHOICES || choices.length > MAX_CHOICES) return { error: `A question needs ${MIN_CHOICES} to ${MAX_CHOICES} answer choices.` };
    if (choices.some((c) => !c)) return { error: "Fill in every answer choice, or remove the empty ones." };
    if (choices.some((c) => c.length > 1000)) return { error: "Keep each answer choice to 1,000 characters or fewer." };
    if (isMulti) {
      if (!correctSet.length) return { error: "Tick at least one right answer." };
      if (correctSet.some((n) => n > choices.length)) return invalid;
    } else if (!Number.isInteger(correct) || correct < 1 || correct > choices.length) return { error: "Mark the correct answer." };
    const tooLong = feedbackProblem(feedback);
    if (tooLong) return { error: tooLong };
  }
  if (explanation.length > 5000) return { error: "Keep the explanation to 5,000 characters or fewer." };
  if (rich?.problem) return { error: rich.problem };
  // Pictures (as the bank's editor posts them), read before anything is made.
  const picturesRaw = formData.get("pictures");
  let pictures: unknown = null;
  if (picturesRaw !== null) {
    try {
      pictures = JSON.parse(String(picturesRaw)) as unknown;
    } catch {
      return invalid;
    }
    if (!Array.isArray(pictures)) return invalid;
    if (pictures.length > 20) return { error: "A question can have up to 20 pictures." };
  }
  const pointsError = pointsProblem(points);
  if (pointsError) return { error: pointsError };

  // Try again, after the first try made it and its answer got lost: only what comes after is done again.
  const before = sentBefore(formData) ? await questionMade(testId, prompt) : null;
  let objectiveId: string | null = null;
  if (before) {
    // It has its skill.
  } else if (saveTo === "existing") {
    objectiveId = String(formData.get("skillId") ?? "");
    if (!isUuid(objectiveId)) return { error: "Choose a skill." };
  } else if (saveTo === "new") {
    const name = String(formData.get("skillName") ?? "").trim();
    const unit = String(formData.get("skillUnit") ?? "");
    if (!name) return { error: "Name the new skill." };
    if (name.length > 200) return { error: "Keep the skill's name to 200 characters or fewer." };
    if (unit !== "" && !isUuid(unit)) return invalid;
    const already = sentBefore(formData) ? await madeBefore(await createClient(), "learning_objectives", { course_id: courseId, title: name }, "changed_at") : null;
    const made = already ? { data: already, error: null } : await rpc("create_objective", {
      p_course_id: courseId,
      p_unit_id: unit || null,
      p_code: null,
      p_title: name,
      p_description: null,
    });
    if (made.error || typeof made.data !== "string") return { error: made.error ?? TRY_AGAIN };
    objectiveId = made.data;
  } else if (saveTo !== "test") {
    return invalid;
  }

  const common = { p_objective_id: objectiveId, p_prompt: prompt, p_explanation: explanation, p_points: points };
  const shuffle = formData.get("shuffle") !== "off";
  const [type, fn, args]: [string, string, Record<string, unknown>] = isBlanks
    ? ["blanks", "create_test_blanks_question", { ...common, p_blanks: blanks }]
    : settings
      ? [settings.type, "create_test_spec_question", { ...common, p_type: settings.type, p_spec: settings.spec }]
    : isNumber
      ? ["number", "create_test_number_question", { ...common, p_number: spec }]
      : isMulti
        ? ["choices", "create_test_choices_question", { ...common, p_choices: choices, p_correct: correctSet, p_shuffle_choices: shuffle }]
        : ["choice", "create_test_question", { ...common, p_choices: choices, p_correct_index: correct, p_shuffle_choices: shuffle }];
  const { data: questionId, error } = before
    ? { data: before, error: null }
    : held === true
      ? await rpc("create_held_question", { p_assessment_id: testId, p_type: type, p_args: args })
      : await rpc(fn, { p_assessment_id: testId, ...args });
  if (error) {
    refresh(courseId);
    return { error: saveTo === "new" ? `The new skill was made, but the question wasn't saved: ${error}` : error };
  }
  // Made, whatever comes next: a held one still has to be put with the waiting changes.
  const question = typeof questionId === "string" ? { id: questionId, prompt, points } : undefined;
  // Its pictures first: the formatted text points at them.
  if (pictures && typeof questionId === "string") {
    const placed = await rpc("set_question_pictures", { p_question_id: questionId, p_pictures: pictures });
    if (placed.error) {
      refresh(courseId);
      return { question, error: `The question was added, but not its pictures: ${placed.error} Edit the question to add them again.` };
    }
  }
  if (formData.get("partPoints") === "off" && typeof questionId === "string") {
    const saved = await rpc("set_question_part_points", { p_question_id: questionId, p_on: false });
    if (saved.error) {
      refresh(courseId);
      return { question, error: `The question was added, but partial points are still on: ${saved.error} Open the question in the bank and save it again.` };
    }
  }
  if (feedback && typeof questionId === "string") {
    const saved = await rpc("set_question_feedback", feedbackArgs(questionId, feedback));
    if (saved.error) {
      refresh(courseId);
      return { question, error: `The question was added, but not its feedback for each answer: ${saved.error} Edit the question to add it again.` };
    }
  }
  if (rich && typeof questionId === "string") {
    const saved = await rpc("set_question_rich_text", {
      p_question_id: questionId,
      p_prompt_html: rich.promptHtml,
      p_explanation_html: rich.explanationHtml,
      p_choices_html: isNumber || isBlanks || settings ? null : rich.choicesHtml,
    });
    if (saved.error) {
      refresh(courseId);
      return { question, error: `Saved, but not its formatting (math, tables, bold…): ${saved.error} Open the question in the bank and save it again.` };
    }
  }
  refresh(courseId);
  return { saved: true, question };
}

export async function setTestArchived(courseId: string, testId: string, archived: boolean): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(testId) || typeof archived !== "boolean") return invalid;
  const { error } = await rpc("set_test_archived", { p_assessment_id: testId, p_archived: archived });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

/** Removes a test that was never assigned, then goes back to the Units tab. */
export async function removeTest(courseId: string, testId: string): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(testId)) return invalid;
  const { error } = await rpc("remove_test", { p_assessment_id: testId });
  if (error) return { error };
  refresh(courseId);
  redirect(classUnitsPath(courseId));
}

/** "Release to practice": a held question goes back into practice now, for good. */
export async function releaseHeldQuestion(courseId: string, questionId: string): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(questionId)) return invalid;
  const { error } = await rpc("release_held_question", { p_question_id: questionId });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

// ---------------------------------------------------------------------------
// The test in a period

export async function setTestPeriodArchived(courseId: string, assignmentId: string, archived: boolean): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(assignmentId) || typeof archived !== "boolean") return invalid;
  const { error } = await rpc("set_test_period_archived", { p_assignment_id: assignmentId, p_archived: archived });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

/**
 * "Close now": the period's test closes now (with or without a close time).
 * Attempts in progress end as the timer would end them; students with extra
 * time keep only their extra minutes.
 */
export async function closeTestPeriodNow(courseId: string, assignmentId: string): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(assignmentId)) return invalid;
  const { error } = await rpc("close_test_period_now", { p_assignment_id: assignmentId });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

/** "Release results": students in the period see their scores now. */
export async function releaseTestResults(courseId: string, assignmentId: string): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(assignmentId)) return invalid;
  const { error } = await rpc("release_test_results", { p_assignment_id: assignmentId });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

// Teacher controls on one student (docs/redesign-phase-8-plan.md, 8c). The
// database checks the period is the teacher's and the student is in it, and
// audits each change.

const readIso = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  return s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : null;
};

/** Extra time on this test for one student: "standing" (their usual extra time), or 1 to 3 in quarters. */
export async function setTestStudentTime(
  courseId: string,
  assignmentId: string,
  studentId: string,
  _previous: TestFormState,
  formData: FormData,
): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(assignmentId) || !isUuid(studentId)) return invalid;
  const raw = String(formData.get("multiplier") ?? "");
  const multiplier = raw === "standing" ? null : Number(raw);
  if (multiplier !== null && !(multiplier >= 1 && multiplier <= 3 && Number.isInteger(multiplier * 4))) {
    return { error: "Choose their usual extra time, none, or 1.25× to 3×." };
  }
  const { error } = await rpc("set_test_student_time", { p_assignment_id: assignmentId, p_student_id: studentId, p_multiplier: multiplier });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

/** Another attempt for a student who has submitted, optionally in their own window. */
export async function allowAnotherAttempt(
  courseId: string,
  assignmentId: string,
  studentId: string,
  _previous: TestFormState,
  formData: FormData,
): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(assignmentId) || !isUuid(studentId)) return invalid;
  const opensAt = readIso(formData.get("opensAt"));
  const closesAt = readIso(formData.get("closesAt"));
  if ((opensAt === null) !== (closesAt === null)) return { error: "Give both the open and close time, or neither." };
  if (sentBefore(formData)) {
    // Try again, after the first try gave it and its answer got lost: one attempt, not two.
    const { data } = await (await createClient())
      .from("assessment_assignment_changes")
      .select("id")
      .match({ assignment_id: assignmentId, student_id: studentId, kind: "another_attempt" })
      .gte("changed_at", justNow())
      .limit(1);
    if (data?.length) {
      refresh(courseId);
      return { saved: true };
    }
  }
  const { error } = await rpc("allow_another_attempt", {
    p_assignment_id: assignmentId,
    p_student_id: studentId,
    p_opens_at: opensAt,
    p_closes_at: closesAt,
  });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

/** Counts a typed answer as right after a test (or takes that back), and scores every test with it again. */
export async function acceptTestAnswer(
  courseId: string,
  questionId: string,
  given: { position: number; answer: string; unit: string | null },
  on: boolean,
): Promise<{ error: string } | { error?: undefined; students: number; points: number | null; byHand: number }> {
  if (!isUuid(courseId) || !isUuid(questionId) || !Number.isInteger(given?.position) || typeof given.answer !== "string") return { error: RELOAD };
  const { data, error } = await rpc("accept_test_answer", {
    p_question_id: questionId,
    p_position: given.position,
    p_answer: given.answer,
    p_unit: typeof given.unit === "string" ? given.unit : null,
    p_on: on === true,
  });
  if (error) return { error };
  refresh(courseId);
  const r = data as { students: number; points: number | null; by_hand: number };
  return { students: r.students, points: r.points === null ? null : Number(r.points), byHand: r.by_hand };
}

/** The teacher's score for one attempt, with a note; "computed" puts the graded score back. */
export async function overrideTestScore(courseId: string, attemptId: string, _previous: TestFormState, formData: FormData): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(attemptId)) return invalid;
  const computed = formData.get("computed") === "1";
  const raw = String(formData.get("percent") ?? "").trim();
  const percent = computed ? null : Number(raw);
  if (!computed && (raw === "" || !Number.isFinite(percent) || percent! < 0 || percent! > 100)) {
    return { error: "Enter a score from 0 to 100 percent." };
  }
  const note = String(formData.get("note") ?? "").trim();
  if (note.length < 1 || note.length > 500) return { error: "Say why (up to 500 characters)." };
  const { error } = await rpc("override_test_score", { p_attempt_id: attemptId, p_score_percent: percent, p_note: note });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

// ---------------------------------------------------------------------------
// Grading typed and paper answers

/** `now`: someone else changed it since `was`, so nothing is saved, and this is the score as it is. */
export type GradeReply = { error?: string; toGrade?: number; now?: Grade };

const isGrade = (g: Grade) => typeof g === "object" && g !== null && typeof g.comment === "string" && Array.isArray(g.rows) && Array.isArray(g.rowComments);

/** The score as it is now, if it isn't `was` any more. The look and the save are two steps, so two saves in the same moment can still pass each other. */
async function changedSince(attemptId: string, questionId: string, was: Grade): Promise<GradeReply | null> {
  const supabase = await createClient();
  const { data: g, error } = await supabase
    .from("assessment_answer_grades")
    .select("points, comment, rubric_points, rubric_comments, own_points")
    .eq("attempt_id", attemptId)
    .eq("question_id", questionId)
    .maybeSingle();
  if (error) return { error: "Couldn't save. Check your connection and try again." };
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const now: Grade = {
    points: g?.points == null ? null : Number(g.points),
    comment: (g?.comment as string | null | undefined) ?? "",
    rows: list(g?.rubric_points).map((p) => (typeof p === "number" ? p : null)),
    rowComments: list(g?.rubric_comments).map((c) => (typeof c === "string" ? c : "")),
    own: g?.own_points == null ? null : Number(g.own_points),
  };
  return sameGrade(was, now) ? null : { now };
}

/** One answer scored with its rubric. Its points are the rows' share of what the question is worth, or the teacher's own, once every row is scored. */
export async function gradeTestAnswerRubric(attemptId: string, questionId: string, rows: (number | null)[], rowComments: string[], comment: string, own: number | null, was: Grade): Promise<GradeReply & { points?: number | null }> {
  if (!isUuid(attemptId) || !isUuid(questionId) || typeof comment !== "string" || !Array.isArray(rows) || !rows.every((p) => p === null || (typeof p === "number" && Number.isFinite(p)))) return invalid;
  if (!Array.isArray(rowComments) || !rowComments.every((c) => typeof c === "string") || (own !== null && (typeof own !== "number" || !Number.isFinite(own)))) return invalid;
  if (!isGrade(was)) return invalid;
  const changed = await changedSince(attemptId, questionId, was);
  if (changed) return changed;
  const { data, error } = await rpc("grade_test_answer_rubric", { p_attempt_id: attemptId, p_question_id: questionId, p_rubric_points: rows, p_row_comments: rowComments, p_comment: comment, p_own_points: own });
  if (error) return { error };
  const r = data as { to_grade?: number; points?: number | string | null } | null;
  return { toGrade: Number(r?.to_grade ?? 0), points: r?.points === null || r?.points === undefined ? null : Number(r.points) };
}

/** One answer's points and comment (points null: back to "to grade"). */
export async function gradeTestAnswer(attemptId: string, questionId: string, points: number | null, comment: string, was: Grade): Promise<GradeReply> {
  if (!isUuid(attemptId) || !isUuid(questionId) || typeof comment !== "string" || (points !== null && (typeof points !== "number" || !Number.isFinite(points)))) {
    return invalid;
  }
  if (!isGrade(was)) return invalid;
  const changed = await changedSince(attemptId, questionId, was);
  if (changed) return changed;
  // Nothing is refreshed: the page keeps its own points, and every other page reads them when it opens.
  const { data, error } = await rpc("grade_test_answer", { p_attempt_id: attemptId, p_question_id: questionId, p_points: points, p_comment: comment });
  if (error) return { error };
  return { toGrade: Number((data as { to_grade?: number } | null)?.to_grade ?? 0) };
}
