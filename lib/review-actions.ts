"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { explain } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

// Every write goes through a database RPC, which checks ownership, review
// state and the publication rules (each objective needs 10 active questions).

export type FormState = { error?: string } | undefined;

function refresh(reviewId?: string) {
  revalidatePath("/reviews");
  if (reviewId) revalidatePath(`/reviews/${reviewId}`);
  // Practice is listed on its class's Units tab and Overview.
  revalidatePath("/classes", "layout");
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
  let id = reviewId;
  if (id === null) {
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
    id = data;
  } else {
    const { error } = await supabase.rpc("update_review", {
      p_review_id: id,
      p_title: title,
      p_description: description,
    });
    if (error) return { error: explain(error) };
  }
  refresh(id);
  redirect(`/reviews/${id}`);
}

/** Replaces the review's objectives; array order is display order. */
export async function setReviewObjectives(reviewId: string, objectiveIds: string[]): Promise<FormState> {
  if (!isUuid(reviewId) || !Array.isArray(objectiveIds) || !objectiveIds.every(isUuid)) {
    return { error: "Invalid request." };
  }
  if (new Set(objectiveIds).size !== objectiveIds.length) return { error: "Each objective can be added once." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_review_objectives", {
    p_review_id: reviewId,
    p_objective_ids: objectiveIds,
  });
  if (error) return { error: explain(error) };
  refresh(reviewId);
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
  refresh(reviewId);
  if (op === "duplicate" && typeof data === "string") redirect(`/reviews/${data}`);
  return undefined;
}
