"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";
import { isSomeoneElses, SOMEONE_ELSE } from "@/lib/whose-page";
import { withVideoPictures } from "@/lib/student-video-pictures";
import { toStudentQuestion, type StudentQuestion, type VideoAnswerInput } from "@/lib/video-questions";

// A student's own actions on a unit video (watching progress itself goes
// through app/api/video-progress so it can be sent as a page closes).

/** Google Drive videos can't be followed: "I've watched it". */
export async function markVideoWatched(periodVideoId: string, me: string): Promise<{ error?: string; someoneElse?: boolean } | undefined> {
  if (!isUuid(periodVideoId)) return { error: "This page is out of date. Reload it and try again." };
  if (await isSomeoneElses(me)) return { error: SOMEONE_ELSE, someoneElse: true };
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_video_watched", { p_assignment_id: periodVideoId });
  if (error) {
    return {
      error:
        error.code === "42501"
          ? "This video isn't open for you any more. Go back to Home to see what's due."
          : "Couldn't save that. Check your connection and try again.",
    };
  }
  revalidatePath("/");
  revalidatePath(`/videos/${periodVideoId}`);
  return undefined;
}

/** The player couldn't play the video: tell the teacher (once; it's fine to call again). */
export async function reportVideoProblem(periodVideoId: string): Promise<void> {
  if (!isUuid(periodVideoId)) return;
  const supabase = await createClient();
  // Nothing to show the student if this fails: the player already says what to do.
  await supabase.rpc("report_video_problem", { p_assignment_id: periodVideoId });
}

export type AnswerResult =
  | {
      ok: true;
      question: StudentQuestion;
      correct: boolean | null;
      finished: boolean;
      earned: number;
      possible: number;
      done: number;
      total: number;
    }
  | { ok: false; error: string; retry: boolean; closed?: boolean; already?: boolean };

/**
 * A try at one question (a choice, or a written answer). The server checks
 * they reached it and have tries left, and only then says if it was right.
 * `retry`: a dropped connection, so the page keeps the answer and sends it again.
 */
export async function answerVideoQuestion(
  periodVideoId: string,
  questionId: string,
  answer: VideoAnswerInput,
  me: string,
): Promise<AnswerResult> {
  if (!isUuid(periodVideoId) || !isUuid(questionId) || !answer || typeof answer !== "object") {
    return { ok: false, error: "This page is out of date. Reload it and try again.", retry: false };
  }
  // Checks who is signed in before it saves the answer.
  if (await isSomeoneElses(me)) return { ok: false, error: SOMEONE_ELSE, retry: false };
  const supabase = await createClient();
  if ("number" in answer) {
    // A number try: the plain form the page read, and the units box.
    if (typeof answer.number !== "string" || answer.number.length > 100 || (answer.unit !== null && (typeof answer.unit !== "string" || answer.unit.length > 30))) {
      return { ok: false, error: "This page is out of date. Reload it and try again.", retry: false };
    }
    const { data, error } = await supabase.rpc("answer_video_number_question", {
      p_assignment_id: periodVideoId,
      p_question_id: questionId,
      p_typed: answer.number,
      p_unit: answer.unit,
    });
    return answered(supabase, data, error);
  }
  const choiceId = "choiceId" in answer ? answer.choiceId : null;
  const text = "text" in answer ? answer.text : null;
  if ((choiceId !== null && !isUuid(choiceId)) || (text !== null && (typeof text !== "string" || text.length > 5000))) {
    return { ok: false, error: "This page is out of date. Reload it and try again.", retry: false };
  }
  const { data, error } = await supabase.rpc("answer_video_question", {
    p_assignment_id: periodVideoId,
    p_question_id: questionId,
    p_choice_id: choiceId,
    p_text: text,
  });
  return answered(supabase, data, error);
}

async function answered(
  supabase: Awaited<ReturnType<typeof createClient>>,
  data: unknown,
  error: { code?: string; message: string } | null,
): Promise<AnswerResult> {
  if (error) {
    if (error.code === "42501") {
      return { ok: false, error: "This video isn't open for you any more. Go back to Home to see what's due.", retry: false, closed: true };
    }
    const m = /^mastery_lab: (.+)$/.exec(error.message);
    if (m && ["22023", "23514"].includes(error.code ?? "")) {
      // A resend after a dropped connection that had already been saved:
      // the page reloads the questions to show it.
      const already = /already answered/.test(m[1]);
      return { ok: false, error: m[1].charAt(0).toUpperCase() + m[1].slice(1) + ".", retry: false, already };
    }
    return { ok: false, error: "Not saved, retrying…", retry: true };
  }
  const r = data as Record<string, unknown>;
  revalidatePath("/");
  // Its pictures again: a wrong try now shows the feedback's.
  const question = toStudentQuestion(r);
  await withVideoPictures(supabase, [question]);
  return {
    ok: true,
    question,
    correct: r.correct === null || r.correct === undefined ? null : r.correct === true,
    finished: r.finished === true,
    earned: Number(r.earned ?? 0),
    possible: Number(r.possible ?? 0),
    done: Number(r.doneCount ?? 0),
    total: Number(r.total ?? 0),
  };
}
