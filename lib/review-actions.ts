"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { explain } from "@/lib/db-errors";
import { practicePath } from "@/lib/paths";
import { practiceHome } from "@/lib/practice-home";
import { createClient } from "@/lib/supabase/server";

// Every write goes through a database RPC, which checks ownership, review
// state and the publication rules (each objective needs 10 active questions).

export type FormState = { error?: string } | undefined;

/** Practice pages all live under its class; Home lists practice in progress. */
function refresh() {
  revalidatePath("/classes", "layout");
  revalidatePath("/");
}

export async function saveReview(
  reviewId: string | null,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  if (reviewId !== null && !isUuid(reviewId)) return { error: "Invalid request." };
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  if (!title) return { error: "Enter a title." };
  if (title.length > 200) return { error: "Keep the title to 200 characters or fewer." };
  if (description.length > 2000) return { error: "Keep the description to 2,000 characters or fewer." };

  const supabase = await createClient();
  if (reviewId === null) {
    // A new practice goes in a class (and maybe a unit), from + New or the class choice.
    const courseId = String(formData.get("course") ?? "");
    const unitId = String(formData.get("unit") ?? "") || null;
    if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId))) return { error: "Choose a class." };
    const { data, error } = await supabase.rpc("create_review", {
      p_course_id: courseId,
      p_unit_id: unitId,
      p_title: title,
      p_description: description,
    });
    if (error || typeof data !== "string") return { error: error ? explain(error) : "Something went wrong." };
    refresh();
    redirect(practicePath(courseId, data));
  }
  const { error } = await supabase.rpc("update_review", {
    p_review_id: reviewId,
    p_title: title,
    p_description: description,
  });
  if (error) return { error: explain(error) };
  refresh();
  redirect(await practiceHome(reviewId));
}

/** Replaces the review's objectives; array order is display order. */
export async function setReviewObjectives(reviewId: string, objectiveIds: string[]): Promise<FormState> {
  if (!isUuid(reviewId) || !Array.isArray(objectiveIds) || !objectiveIds.every(isUuid)) {
    return { error: "Invalid request." };
  }
  if (new Set(objectiveIds).size !== objectiveIds.length) return { error: "Each skill can be added once." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_review_objectives", {
    p_review_id: reviewId,
    p_objective_ids: objectiveIds,
  });
  if (error) return { error: explain(error) };
  refresh();
  return undefined;
}

type ReviewOp = "publish" | "unpublish" | "archive" | "unarchive" | "duplicate";

const rpcFor: Record<ReviewOp, string> = {
  publish: "publish_review",
  unpublish: "unpublish_review",
  archive: "archive_review",
  unarchive: "unarchive_review",
  duplicate: "duplicate_review",
};

export async function reviewAction(op: ReviewOp, reviewId: string): Promise<FormState> {
  if (!(op in rpcFor) || !isUuid(reviewId)) return { error: "Invalid request." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(rpcFor[op], { p_review_id: reviewId });
  if (error) return { error: explain(error) };
  refresh();
  // The copy is in the same class.
  if (op === "duplicate" && typeof data === "string") redirect(await practiceHome(data));
  return undefined;
}
