"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { RELOAD, explain } from "@/lib/db-errors";
import { newQuestionPath, skillPath } from "@/lib/paths";
import { richToPlain, sanitizeRich } from "@/lib/rich-text-levels";
import { madeWith, sentBefore } from "@/lib/sent-before";
import { createClient } from "@/lib/supabase/server";

// Shared passages (K5): written once, shown with each of their questions.
// Every write is an RPC that checks the passage is the teacher's
// (migration 20270205120000).

export type PassageFormState = { error?: string } | undefined;

const MAX_HTML = 200_000;

function refresh() {
  revalidatePath("/classes", "layout");
}

/**
 * Saves a passage from its form: "course", "objectiveId", "passageId" (empty
 * for a new one), "title", "body" (rich text, Question level). A passage
 * already given to students gets a revised copy for the questions nobody has
 * been given yet; the answered ones keep it as it was. "next" = "question"
 * goes on to a new question about it.
 */
export async function savePassage(_prev: PassageFormState, formData: FormData): Promise<PassageFormState> {
  const courseId = String(formData.get("course") ?? "");
  const objectiveId = String(formData.get("objectiveId") ?? "");
  const passageId = String(formData.get("passageId") ?? "");
  if (!isUuid(courseId) || !isUuid(objectiveId) || (passageId && !isUuid(passageId))) return { error: RELOAD };
  const title = String(formData.get("title") ?? "").trim();
  const html = sanitizeRich(String(formData.get("body") ?? ""), "question");
  const text = richToPlain(html, "question").trim();
  if (!title) return { error: "Give the passage a title. Only you see it." };
  if (html.length > MAX_HTML) return { error: "This passage is too long to save. Split it into two passages." };
  if (!text && !/<(img|table)/i.test(html)) return { error: "Write the passage first: it needs some text." };

  const supabase = await createClient();
  let id = passageId;
  if (!id) {
    const since = sentBefore(formData);
    const [made] = since ? await madeWith(supabase, "question_passages", { objective_id: objectiveId, title, body_html: html }, since) : [];
    const { data, error } = made ? { data: made, error: null } : await supabase.rpc("create_passage", { p_objective_id: objectiveId, p_title: title, p_body_html: html, p_body_text: text.slice(0, 100_000) });
    if (error || !data) return { error: error ? explain(error) : RELOAD };
    id = data as string;
  } else {
    const { data: current } = await supabase.from("question_passages").select("body_html").eq("id", id).maybeSingle();
    if (!current) return { error: RELOAD };
    let target = id;
    if (current.body_html !== html) {
      const { data: frozen } = await supabase.from("questions").select("id").eq("passage_id", id).not("first_issued_at", "is", null).limit(1);
      if (frozen && frozen.length > 0) {
        const { data: copy, error } = await supabase.rpc("revise_passage", { p_passage_id: id });
        if (error || !copy) return { error: error ? explain(error) : RELOAD };
        target = copy as string;
      }
    }
    const { error } = await supabase.rpc("update_passage", { p_passage_id: target, p_title: title, p_body_html: html, p_body_text: text.slice(0, 100_000) });
    if (error) return { error: explain(error) };
    id = target;
  }
  refresh();
  if (formData.get("next") === "question") redirect(`${newQuestionPath(courseId, objectiveId)}?passage=${id}`);
  redirect(`${skillPath(courseId, objectiveId)}#passage-${id}`);
}

/** Removes a passage nobody has been given; its questions stay, without it. */
export async function deletePassage(courseId: string, objectiveId: string, passageId: string): Promise<PassageFormState> {
  if (!isUuid(courseId) || !isUuid(objectiveId) || !isUuid(passageId)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_passage", { p_passage_id: passageId });
  if (error) return { error: explain(error) };
  refresh();
  redirect(skillPath(courseId, objectiveId));
}
