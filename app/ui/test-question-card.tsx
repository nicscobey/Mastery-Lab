"use client";

import { FileAnswerInput } from "@/app/ui/answer-files";
import { BlanksText } from "@/app/ui/blanks-text";
import { EMPTY_ANSWER, NumberAnswerInput, type TypedAnswer } from "@/app/ui/number-answer-input";
import { PlacedAnswer } from "@/app/ui/placed-answer";
import { QuestionText } from "@/app/ui/question-text";
import { OnPaperInput, WrittenAnswerInput } from "@/app/ui/written-answer";
import { CHOICE_LETTERS as LETTERS } from "@/lib/choice-letters";
import { SELECT_ALL } from "@/lib/choices-answer";
import { AskedRubric } from "@/app/ui/rubric/view";
import { paperAsk, writtenAsk, type Given } from "@/lib/graded-answers";
import { isPlaced, type PlacedAsk, type PlacedGiven } from "@/lib/placed-answers";
import type { PaperQuestion } from "@/lib/test-sitting";

/** A choice, or (a number question) what's in the boxes; never both. */
/** `ticks`: All that apply's ticked boxes (null for other questions). */
/** fills: Fill in the blanks, what's in each blank (all empty: no answer). */
export type Answer = { choice: string | null; typed: TypedAnswer | null; flagged: boolean; ticks?: string[] | null; fills?: string[] | null; /** A question the teacher grades, or one with things to place. */ given?: Given | PlacedGiven | null };
export const filledIn = (a: Answer | undefined) => (a?.fills ?? []).some((b) => b.trim() !== "");

/** What a file answer needs from the sitting. */
export type SittingFiles = { /** Null in a preview. */ attemptId: string | null; onPick: () => void; onBusy: (questionId: string, busy: boolean) => void };

/** One question on a quiz or test, as the student answers it (the editor's "See as a student" shows it too). */
export function QuestionCard({
  number,
  question: q,
  answer,
  onChange,
  disabled,
  saved,
  files,
  passageAnchor,
}: {
  number: number;
  question: PaperQuestion;
  answer: Answer;
  onChange: (a: Answer) => void;
  disabled: boolean;
  /** Nothing waiting to be saved. */
  saved: boolean;
  files: SittingFiles;
  /** Shared passages (K5): where this question's passage is on the page, for "Back to the passage". */
  passageAnchor?: string;
}) {
  const points = Number(q.points);
  return (
    <li id={`question-${number}`} className="scroll-mt-28 panel p-5" data-testid="test-question">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-500">
          Question {number} · {points} {points === 1 ? "point" : "points"}
        </h2>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            checked={answer.flagged}
            disabled={disabled}
            onChange={(e) => onChange({ ...answer, flagged: e.target.checked })}
            className="[--check:var(--color-amber-500)]"
          />
          Flag for review
        </label>
      </div>
      {passageAnchor && (
        <a href={`#${passageAnchor}`} className="mt-1 inline-block text-sm font-semibold text-brand-700 underline">
          Back to the passage
        </a>
      )}
      {q.answer_type === "blanks" ? (
        <div className="mt-2">
          <BlanksText
            html={q.prompt_html}
            text={q.prompt}
            pictures={q.pictures}
            layout={q.blanks ?? []}
            values={answer.fills ?? []}
            onChange={(i, v) => {
              const fills = (q.blanks ?? []).map((_, j) => (j === i ? v : (answer.fills?.[j] ?? "")));
              onChange({ ...answer, fills });
            }}
            disabled={disabled}
            testId={`test-blanks-${number}`}
          />
          {filledIn(answer) && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange({ ...answer, fills: (q.blanks ?? []).map(() => "") })}
              className="mt-2 min-h-9 text-sm font-semibold text-brand-700 underline"
            >
              Clear answer
            </button>
          )}
        </div>
      ) : (
      <div className="mt-2 text-lg">
        <QuestionText text={q.prompt} html={q.prompt_html} pictures={q.pictures} />
      </div>
      )}
      <AskedRubric ask={q.ask} />
      {q.answer_type === "blanks" ? null : q.answer_type === "written" ? (
        <WrittenAnswerInput
          ask={writtenAsk(q.ask)}
          value={answer.given && "text" in answer.given ? answer.given : null}
          onChange={(given) => onChange({ ...answer, given })}
          disabled={disabled}
          saved={saved}
        />
      ) : q.answer_type === "paper" && paperAsk(q.ask).how === "file" ? (
        <FileAnswerInput
          attemptId={files.attemptId}
          questionId={q.question_id}
          types={paperAsk(q.ask).file_types ?? []}
          given={answer.given && "files" in answer.given ? answer.given.files : 0}
          onCount={(n) => onChange({ ...answer, given: n > 0 ? { files: n } : null })}
          onBusy={(busy) => files.onBusy(q.question_id, busy)}
          onPick={files.onPick}
          disabled={disabled}
        />
      ) : q.answer_type === "paper" ? (
        <OnPaperInput upload={paperAsk(q.ask).upload === true} number={number} done={Boolean(answer.given)} onChange={(done) => onChange({ ...answer, given: done ? { done: true } : null })} disabled={disabled} />
      ) : isPlaced(q.answer_type) ? (
        <>
          <PlacedAnswer type={q.answer_type} ask={q.ask as PlacedAsk} given={(answer.given as PlacedGiven | null | undefined) ?? null} onChange={(given) => onChange({ ...answer, given })} disabled={disabled} pictures={q.pictures} />
          {answer.given && (
            <button type="button" disabled={disabled} onClick={() => onChange({ ...answer, given: null })} className="mt-2 min-h-9 text-sm font-semibold text-brand-700 underline">
              Clear answer
            </button>
          )}
        </>
      ) : q.answer_type === "number" ? (
        <div className="mt-3">
          <NumberAnswerInput
            value={answer.typed ?? EMPTY_ANSWER}
            onChange={(typed) => onChange({ ...answer, typed })}
            asksUnit={Boolean(q.asks_unit)}
            disabled={disabled}
          />
          {answer.typed && (answer.typed.number || answer.typed.exponent || answer.typed.unit) && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange({ ...answer, typed: EMPTY_ANSWER })}
              className="mt-2 min-h-9 text-sm font-semibold text-brand-700 underline"
            >
              Clear answer
            </button>
          )}
        </div>
      ) : (
      <>
      <fieldset className="mt-3 space-y-2" disabled={disabled}>
        {q.answer_type === "choices" ? (
          <legend className="mb-1 text-sm text-slate-600" data-testid="select-all">
            {SELECT_ALL}
          </legend>
        ) : (
          <legend className="sr-only">Answer for question {number}</legend>
        )}
        {q.choices.map((c, i) => {
          const multi = q.answer_type === "choices";
          const ticks = answer.ticks ?? [];
          const on = multi ? ticks.includes(c.id) : answer.choice === c.id;
          return (
          <label
            key={c.id}
            className={`answer text-base ${on ? "answer-on" : ""}`}
          >
            {multi ? (
              <input
                type="checkbox"
                checked={on}
                // Saved in the order shown, so the same boxes always save the same.
                onChange={(e) => {
                  const keep = e.target.checked ? [...ticks, c.id] : ticks.filter((x) => x !== c.id);
                  onChange({ ...answer, ticks: q.choices.flatMap((x) => (keep.includes(x.id) ? [x.id] : [])) });
                }}
                className="shrink-0"
              />
            ) : (
            <input
              type="radio"
              name={`answer-${q.question_id}`}
              checked={answer.choice === c.id}
              onChange={() => onChange({ ...answer, choice: c.id })}
              className="shrink-0"
            />
            )}
            <span className={`answer-letter ${multi ? "rounded-md" : "rounded-full"}`}>{LETTERS[i]}</span>
            <span className="min-w-0 flex-1">
              <QuestionText as="span" text={c.body} html={c.body_html} pictures={q.pictures} className="whitespace-pre-wrap text-slate-900" label="Picture in the choice" />
            </span>
          </label>
          );
        })}
      </fieldset>
      {(answer.choice || (answer.ticks?.length ?? 0) > 0) && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange({ ...answer, choice: null, ticks: answer.ticks ? [] : answer.ticks })}
          className="mt-2 min-h-9 text-sm font-semibold text-brand-700 underline"
        >
          Clear answer
        </button>
      )}
      </>
      )}
    </li>
  );
}
