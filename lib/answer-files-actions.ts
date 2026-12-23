"use server";

import { requireUser } from "@/lib/auth";
import type { AnswerPage, PaperPhotosInfo } from "@/lib/answer-files";
import { answerPagesOf } from "@/lib/answer-files-data";
import { isUuid } from "@/lib/classes";
import { plainError, type HandInResult } from "@/lib/hand-in/errors";
import type { NewPage } from "@/lib/hand-in-student-actions";
import type { Sharpness } from "@/lib/hand-in/settings";
import { BUCKET } from "@/lib/hand-in/stitch-run";
import { createClient } from "@/lib/supabase/server";

// A student's files in a quiz or test, and photos of their paper answers
// after it (docs/review/question-types.md, part 6). The browser uploads to
// the private bucket; the database decides what may be added and until when.
// No revalidatePath, like the rest of the sitting (lib/test-sitting-actions.ts).

const stale: HandInResult = { error: "This page is out of date. Reload it and try again.", retry: false };
const LINK_SECONDS = 3600;

export type MyAnswerFiles = {
  /** Where this attempt's files go. */
  folder: string;
  pages: AnswerPage[];
  /** Photos of paper answers: null when this one doesn't take them, or isn't handed in yet. */
  photos: PaperPhotosInfo | null;
};

export async function getMyAnswerFiles(attemptId: string): Promise<MyAnswerFiles | null> {
  const user = await requireUser();
  if (!isUuid(attemptId)) return null;
  const supabase = await createClient();
  const [pages, photos] = await Promise.all([answerPagesOf(supabase, [attemptId], LINK_SECONDS).catch(() => null), supabase.rpc("my_paper_photos", { p_attempt_id: attemptId })]);
  if (!pages || photos.error) return null;
  const p = photos.data as { until: string; server_now: string; photo_check: Sharpness; questions: { number: number; prompt: string }[] | null } | null;
  return {
    folder: `${user.id}/${attemptId}/answers/`,
    pages: pages.get(attemptId) ?? [],
    photos: p && { until: p.until, serverNow: p.server_now, photoCheck: p.photo_check, questions: p.questions ?? [] },
  };
}

export async function addAnswerPage(attemptId: string, questionId: string | null, page: Omit<NewPage, "sharpness" | "brightness">): Promise<HandInResult & { id?: string }> {
  await requireUser();
  if (!isUuid(attemptId) || (questionId !== null && !isUuid(questionId)) || !page || typeof page.path !== "string" || !Number.isInteger(page.bytes)) return stale;
  const size = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_answer_page", {
    p_attempt_id: attemptId,
    p_question_id: questionId,
    p_page: {
      path: page.path,
      thumb_path: page.thumbPath,
      kind: page.kind,
      source: page.source,
      width: size(page.width),
      height: size(page.height),
      bytes: page.bytes,
      original_path: page.original?.path ?? null,
      original_name: page.original?.name ?? null,
    },
  });
  if (error || typeof data !== "string") return error ? plainError(error) : { error: "That page didn't save. Add it again.", retry: true };
  return { ok: true, id: data };
}

export async function removeAnswerPage(pageId: string): Promise<HandInResult> {
  await requireUser();
  if (!isUuid(pageId)) return stale;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("remove_answer_page", { p_page_id: pageId });
  if (error) return plainError(error);
  if (Array.isArray(data) && data.length) await supabase.storage.from(BUCKET).remove(data as string[]);
  return { ok: true };
}

/** Files that went up for a page that didn't save (the bucket lets a student remove only unused ones). */
export async function discardAnswerFiles(attemptId: string, paths: string[]): Promise<void> {
  const user = await requireUser();
  if (!isUuid(attemptId) || !Array.isArray(paths) || paths.length > 60) return;
  const mine = paths.filter((p) => typeof p === "string" && p.startsWith(`${user.id}/${attemptId}/answers/`));
  if (mine.length) await (await createClient()).storage.from(BUCKET).remove(mine);
}
