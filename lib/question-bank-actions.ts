"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { explain } from "@/lib/db-errors";
import { skillPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

// Every write goes through a database RPC, which checks ownership, question
// state (issued questions are frozen) and the pool rules. These actions
// validate input shape and translate database errors into messages.

export type FormState = { error?: string } | undefined;

function refresh(objectiveId?: string) {
  revalidatePath("/question-bank");
  if (objectiveId) revalidatePath(`/question-bank/${objectiveId}`);
  // Skills and their questions show on the class pages (Units tab, skill page).
  revalidatePath("/classes", "layout");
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
  if (objectiveId !== null && !isUuid(objectiveId)) return { error: "Invalid request." };
  const { values, error: invalid } = readObjective(formData);
  if (invalid) return { error: invalid };

  const supabase = await createClient();
  const id = objectiveId;
  if (id === null) {
    // A new skill goes in a class (and maybe a unit), from + New or the class choice.
    const courseId = String(formData.get("course") ?? "");
    const unitId = String(formData.get("unit") ?? "") || null;
    if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId))) return { error: "Choose a class." };
    const { data, error } = await supabase.rpc("create_objective", {
      p_course_id: courseId,
      p_unit_id: unitId,
      p_code: values.code,
      p_title: values.title,
      p_description: values.description,
    });
    if (error || typeof data !== "string") return { error: error ? explain(error) : "Something went wrong." };
    refresh(data);
    redirect(skillPath(courseId, data));
  } else {
    const { error } = await supabase.rpc("update_objective", {
      p_objective_id: id,
      p_code: values.code,
      p_title: values.title,
      p_description: values.description,
    });
    if (error) return { error: explain(error) };
  }

  refresh(id);
  redirect(`/question-bank/${id}`);
}

export async function setObjectiveArchived(
  objectiveId: string,
  archived: boolean,
): Promise<FormState> {
  if (!isUuid(objectiveId)) return { error: "Invalid request." };
  const supabase = await createClient();
  const { error } = await supabase.rpc(archived ? "archive_objective" : "unarchive_objective", {
    p_objective_id: objectiveId,
  });
  if (error) return { error: explain(error) };
  refresh(objectiveId);
  return undefined;
}

// ---------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------

/**
 * Creates (questionId null) or updates a question. The form posts:
 * prompt, choice (2-6, in order), correct (1-based), explanation,
 * objectiveId (the objective to save into), shuffle ("on" when checked) and
 * intent ("draft" or "activate").
 */
export async function saveQuestion(
  questionId: string | null,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const objectiveId = String(formData.get("objectiveId") ?? "");
  const prompt = String(formData.get("prompt") ?? "").trim();
  const choices = formData.getAll("choice").map((c) => String(c).trim());
  const correct = Number(formData.get("correct"));
  const explanation = String(formData.get("explanation") ?? "").trim();
  const activate = formData.get("intent") === "activate";
  const shuffle = formData.get("shuffle") === "on";

  if (!isUuid(objectiveId) || (questionId !== null && !isUuid(questionId))) {
    return { error: "Invalid request." };
  }
  if (!prompt) return { error: "Enter the question." };
  if (prompt.length > 5000) return { error: "Keep the question to 5,000 characters or fewer." };
  if (choices.length < 2 || choices.length > 6) return { error: "A question needs 2 to 6 answer choices." };
  if (choices.some((c) => !c)) return { error: "Fill in every answer choice, or remove the empty ones." };
  if (choices.some((c) => c.length > 1000)) return { error: "Keep each answer choice to 1,000 characters or fewer." };
  if (!Number.isInteger(correct) || correct < 1 || correct > choices.length) {
    return { error: "Mark the correct answer." };
  }
  if (explanation.length > 5000) return { error: "Keep the explanation to 5,000 characters or fewer." };

  const supabase = await createClient();
  let id = questionId;
  let previousObjectiveId: string | null = null;
  if (id === null) {
    const { data, error } = await supabase.rpc("create_question", {
      p_objective_id: objectiveId,
      p_prompt: prompt,
      p_choices: choices,
      p_correct_index: correct,
      p_explanation: explanation,
      p_shuffle_choices: shuffle,
    });
    if (error || typeof data !== "string") return { error: error ? explain(error) : "Something went wrong." };
    id = data;
  } else {
    const { data: before } = await supabase
      .from("questions")
      .select("objective_id")
      .eq("id", id)
      .maybeSingle();
    previousObjectiveId = before?.objective_id ?? null;
    const { error } = await supabase.rpc("update_question", {
      p_question_id: id,
      p_objective_id: objectiveId,
      p_prompt: prompt,
      p_choices: choices,
      p_correct_index: correct,
      p_explanation: explanation,
      p_shuffle_choices: shuffle,
    });
    if (error) return { error: explain(error) };
  }

  if (activate) {
    const { data: current } = await supabase.from("questions").select("status").eq("id", id).maybeSingle();
    if (current?.status === "draft") {
      const { error } = await supabase.rpc("activate_question", { p_question_id: id });
      if (error) {
        refresh(objectiveId);
        return { error: `Saved as a draft, but it couldn't be activated: ${explain(error)}` };
      }
    }
  }

  refresh(objectiveId);
  if (previousObjectiveId && previousObjectiveId !== objectiveId) refresh(previousObjectiveId);
  redirect(`/question-bank/${objectiveId}#q-${id}`);
}

type QuestionOp = "activate" | "archive" | "reactivate" | "delete" | "duplicate";

const rpcFor: Record<QuestionOp, string> = {
  activate: "activate_question",
  archive: "archive_question",
  reactivate: "reactivate_question",
  delete: "delete_question",
  duplicate: "duplicate_question",
};

/** Status changes, deletion and duplication of a single question. */
export async function questionAction(
  op: QuestionOp,
  questionId: string,
  objectiveId: string,
): Promise<FormState> {
  if (!(op in rpcFor) || !isUuid(questionId) || !isUuid(objectiveId)) {
    return { error: "Invalid request." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(rpcFor[op], { p_question_id: questionId });
  if (error) return { error: explain(error) };

  refresh(objectiveId);
  if (op === "duplicate" && typeof data === "string") {
    redirect(`/question-bank/${objectiveId}/questions/${data}/edit`);
  }
  return undefined;
}
