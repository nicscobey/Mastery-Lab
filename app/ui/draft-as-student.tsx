"use client";

import { useState } from "react";
import { PopUp } from "@/app/ui/pop-up";
import { QuestionCard, type Answer } from "@/app/ui/test-question-card";
import { layoutOf, type BlankSpec } from "@/lib/blanks-answer";
import { isGraded, previewRubric, readGradedSpec } from "@/lib/graded-answers";
import type { NumberSpec } from "@/lib/number-answer";
import { isPlaced, placedAsk, readPlacedSpec } from "@/lib/placed-answers";
import type { PictureMap } from "@/lib/question-pictures";
import type { AnswerType } from "@/lib/question-types";
import type { PaperQuestion } from "@/lib/test-sitting";

// "See as a student" while writing a question: the question as it is now,
// saved or not, the way a quiz or test asks it. It can be tried; nothing is
// kept or checked. Opened outside the editor's form, so its boxes aren't
// saved with the question.

const NOTHING: Answer = { choice: null, typed: null, flagged: false };

/** The question as written so far, as a quiz or test asks it; or what to fix before it can be shown. */
export function draftQuestion(q: {
  type: AnswerType;
  prompt: string;
  promptHtml: string;
  choices: { body: string; html: string }[];
  blanks: BlankSpec[];
  /** The editor's form: the settings of a number, a question you grade, or one with things to place. */
  form: FormData;
  pictures: PictureMap;
}): PaperQuestion | string {
  if (!q.prompt.trim()) return "Write the question first.";
  const base: PaperQuestion = {
    position: 1,
    question_id: "draft",
    prompt: q.prompt,
    prompt_html: q.promptHtml || null,
    points: Number(q.form.get("points")) || 1,
    choices: [],
    choice_id: null,
    flagged: false,
    answer_type: q.type,
    pictures: q.pictures,
  };
  if (isPlaced(q.type)) {
    const spec = readPlacedSpec(q.type, q.form.get("spec"));
    return typeof spec === "string" ? spec : { ...base, ask: placedAsk(q.type, spec, "draft") };
  }
  if (isGraded(q.type)) {
    const spec = readGradedSpec(q.type, q.form.get("spec"));
    return typeof spec === "string" ? spec : { ...base, ask: { ...spec, rubric: undefined, ...previewRubric(spec) } };
  }
  if (q.type === "number") {
    const spec = JSON.parse(String(q.form.get("number") || "{}")) as Partial<NumberSpec>;
    return { ...base, asks_unit: Boolean(spec.unit) };
  }
  if (q.type === "blanks") return q.blanks.length ? { ...base, blanks: layoutOf(q.blanks) } : "Add a blank to the question first.";
  const choices = q.choices.filter((c) => c.body.trim());
  return choices.length < 2 ? "Write at least 2 choices first." : { ...base, choices: choices.map((c, i) => ({ id: String(i), body: c.body, body_html: c.html || null })) };
}

export function DraftAsStudent({ question, onClose }: { question: PaperQuestion | string; onClose: () => void }) {
  const [answer, setAnswer] = useState(NOTHING);
  return (
    <PopUp title="As a student sees it" size="wide" onClose={onClose} testId="draft-as-student">
      {typeof question === "string" ? (
        <p className="text-slate-700">{question}</p>
      ) : (
        <ol>
          <QuestionCard number={1} question={question} answer={answer} onChange={setAnswer} disabled={false} saved files={{ attemptId: null, onPick: () => {}, onBusy: () => {} }} />
        </ol>
      )}
    </PopUp>
  );
}
