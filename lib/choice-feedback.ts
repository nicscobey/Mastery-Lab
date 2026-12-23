// Feedback for each answer: what a student who picks a choice is told, on
// questions with choices. The switch only shows it or hides it: words that
// were written stay with the question.

export const MAX_CHOICE_FEEDBACK = 2000;

/** `said`: one entry per choice, in order, "" where there are none. */
export type ChoiceFeedback = { on: boolean; said: string[] };

/** The editor's fields; null for a question without choices. */
export function readChoiceFeedback(formData: FormData): ChoiceFeedback | null {
  const on = formData.get("feedback");
  if (on !== "on" && on !== "off") return null;
  return { on: on === "on", said: formData.getAll("choice_feedback").map((s) => String(s).trim()) };
}

export const feedbackProblem = (f: ChoiceFeedback | null): string | null =>
  f?.said.some((s) => s.length > MAX_CHOICE_FEEDBACK) ? "Keep the feedback for each answer to 2,000 characters or fewer." : null;

/** As the database takes it (set_question_feedback). */
export const feedbackArgs = (id: string, f: ChoiceFeedback) => ({ p_question_id: id, p_on: f.on, p_feedback: f.said });
