"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { explain } from "@/lib/db-errors";
import { classUnitsPath, testPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";
import { itemsPayload, pointsProblem, readItems, timeLimitProblem } from "@/lib/test-rules";

// Tests in a class (docs/redesign-phase-8-plan.md, 8a): creating one,
// its settings, its questions (picked, random blocks, written here),
// publishing, archiving and removing. Every rule (the teacher's own class,
// skills in this class, questions locked once a student has started) is
// enforced by the database RPCs; these check the shape of the input and turn
// errors into sentences.

export type TestFormState = { error?: string; saved?: boolean } | undefined;

const invalid = { error: "Invalid request." };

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

const readKind = (formData: FormData) => {
  const kind = String(formData.get("kind") ?? "");
  return kind === "quiz" || kind === "test" ? kind : null;
};

/** New test (a draft) in this class and unit, then its builder. */
export async function createTest(courseId: string, unitId: string | null, _previous: TestFormState, formData: FormData): Promise<TestFormState> {
  if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId))) return invalid;
  const title = String(formData.get("title") ?? "").trim();
  const kind = readKind(formData);
  const instructions = String(formData.get("instructions") ?? "").trim();
  if (!kind) return { error: "Choose Quiz or Test." };
  if (!title) return { error: "Enter a name." };
  if (title.length > 200) return { error: "Keep the name to 200 characters or fewer." };
  if (instructions.length > 5000) return { error: "Keep the instructions to 5,000 characters or fewer." };

  const { data, error } = await rpc("create_test", { p_course_id: courseId, p_unit_id: unitId, p_title: title, p_kind: kind });
  if (error || typeof data !== "string") return { error: error ?? "Something went wrong." };
  if (instructions) {
    const saved = await rpc("update_test", {
      p_assessment_id: data,
      p_title: title,
      p_kind: kind,
      p_instructions: instructions,
      p_time_limit_minutes: 30,
      p_shuffle_questions: true,
      p_shuffle_choices: true,
    });
    if (saved.error) return { error: `The test was created, but its instructions weren't saved: ${saved.error}` };
  }
  refresh(courseId);
  redirect(testPath(courseId, data));
}

/** Name, type, instructions, time limit and shuffles. */
export async function updateTestSettings(courseId: string, testId: string, _previous: TestFormState, formData: FormData): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(testId)) return invalid;
  const title = String(formData.get("title") ?? "").trim();
  const kind = readKind(formData);
  const instructions = String(formData.get("instructions") ?? "").trim();
  const minutes = Number(formData.get("timeLimit"));
  if (!kind) return { error: "Choose Quiz or Test." };
  if (!title) return { error: "Enter a name." };
  if (title.length > 200) return { error: "Keep the name to 200 characters or fewer." };
  if (instructions.length > 5000) return { error: "Keep the instructions to 5,000 characters or fewer." };
  const limitProblem = timeLimitProblem(minutes);
  if (limitProblem) return { error: limitProblem };

  const { error } = await rpc("update_test", {
    p_assessment_id: testId,
    p_title: title,
    p_kind: kind,
    p_instructions: instructions,
    p_time_limit_minutes: minutes,
    p_shuffle_questions: formData.get("shuffleQuestions") === "on",
    p_shuffle_choices: formData.get("shuffleChoices") === "on",
  });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

/** Replaces the test's questions (picked questions and random blocks, in order). */
export async function saveTestItems(courseId: string, testId: string, items: unknown): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(testId)) return invalid;
  const checked = readItems(items, isUuid);
  if (!checked) return invalid;
  const { error } = await rpc("set_test_items", { p_assessment_id: testId, p_items: itemsPayload(checked) });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

/**
 * Writes a question here and adds it at the end of the test. "Save to a
 * skill?": only on this test (the default), an existing skill in this class,
 * or a new skill (made first, in the chosen unit). A question saved to a
 * skill stays out of practice until the test has closed in every period.
 */
export async function writeTestQuestion(courseId: string, testId: string, _previous: TestFormState, formData: FormData): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(testId)) return invalid;
  const prompt = String(formData.get("prompt") ?? "").trim();
  const choices = formData.getAll("choice").map((c) => String(c).trim());
  const correct = Number(formData.get("correct"));
  const explanation = String(formData.get("explanation") ?? "").trim();
  const points = Number(formData.get("points") || 1);
  const saveTo = String(formData.get("saveTo") ?? "test");

  if (!prompt) return { error: "Enter the question." };
  if (prompt.length > 5000) return { error: "Keep the question to 5,000 characters or fewer." };
  if (choices.length < 2 || choices.length > 6) return { error: "A question needs 2 to 6 answer choices." };
  if (choices.some((c) => !c)) return { error: "Fill in every answer choice, or remove the empty ones." };
  if (choices.some((c) => c.length > 1000)) return { error: "Keep each answer choice to 1,000 characters or fewer." };
  if (!Number.isInteger(correct) || correct < 1 || correct > choices.length) return { error: "Mark the correct answer." };
  if (explanation.length > 5000) return { error: "Keep the explanation to 5,000 characters or fewer." };
  const pointsError = pointsProblem(points);
  if (pointsError) return { error: pointsError };

  let objectiveId: string | null = null;
  if (saveTo === "existing") {
    objectiveId = String(formData.get("skillId") ?? "");
    if (!isUuid(objectiveId)) return { error: "Choose a skill." };
  } else if (saveTo === "new") {
    const name = String(formData.get("skillName") ?? "").trim();
    const unit = String(formData.get("skillUnit") ?? "");
    if (!name) return { error: "Name the new skill." };
    if (name.length > 200) return { error: "Keep the skill's name to 200 characters or fewer." };
    if (unit !== "" && !isUuid(unit)) return invalid;
    const made = await rpc("create_objective", {
      p_course_id: courseId,
      p_unit_id: unit || null,
      p_code: null,
      p_title: name,
      p_description: null,
    });
    if (made.error || typeof made.data !== "string") return { error: made.error ?? "Something went wrong." };
    objectiveId = made.data;
  } else if (saveTo !== "test") {
    return invalid;
  }

  const { error } = await rpc("create_test_question", {
    p_assessment_id: testId,
    p_objective_id: objectiveId,
    p_prompt: prompt,
    p_choices: choices,
    p_correct_index: correct,
    p_explanation: explanation,
    p_points: points,
    p_shuffle_choices: formData.get("shuffle") !== "off",
  });
  if (error) {
    refresh(courseId);
    return { error: saveTo === "new" ? `The new skill was made, but the question wasn't saved: ${error}` : error };
  }
  refresh(courseId);
  return { saved: true };
}

export async function publishTest(courseId: string, testId: string): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(testId)) return invalid;
  const { error } = await rpc("publish_test", { p_assessment_id: testId });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

export async function unpublishTest(courseId: string, testId: string): Promise<TestFormState> {
  if (!isUuid(courseId) || !isUuid(testId)) return invalid;
  const { error } = await rpc("unpublish_test", { p_assessment_id: testId });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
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
