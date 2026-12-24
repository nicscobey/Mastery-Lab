"use client";

import { useCallback, useMemo, useState } from "react";
import { MessageIcon } from "@/app/ui/message";
import { GoalReached } from "@/app/ui/next-goal";
import { PassageView } from "@/app/ui/passage-view";
import { QuestionText } from "@/app/ui/question-text";
import { BlanksText } from "@/app/ui/blanks-text";
import { EMPTY_ANSWER, NumberAnswerInput, readAnswer, type TypedAnswer } from "@/app/ui/number-answer-input";
import { PickedFeedback } from "@/app/ui/picked-feedback";
import { PlacedAnswer } from "@/app/ui/placed-answer";
import { blanksLine } from "@/lib/blanks-answer";
import { CHOICE_LETTERS } from "@/lib/choice-letters";
import { answersLine, notQuiteLine, rightLetters, SELECT_ALL } from "@/lib/choices-answer";
import { MASTERY_RULE } from "@/lib/mastery-rule";
import { hintFor, shownAnswerText, type Reading } from "@/lib/number-answer";
import { isPlaced, leftToPlace, marksLine, type PlacedGiven } from "@/lib/placed-answers";
import type { AnswerFeedback, Card } from "@/lib/practice-actions";
import { goalText, moreRightNeeded } from "@/lib/student-pages";

// One practice question, wherever it's practiced: the answer as it's being
// given, the question itself, and what's said once it's checked. Used by
// practice (attempt-runner.tsx) and "Practice what you missed"
// (missed-practice.tsx), so both look and work the same.

const LETTERS = CHOICE_LETTERS;

export type Shown = Card & {
  feedback?: AnswerFeedback;
  selected?: string;
  /** All that apply: the boxes ticked, as sent. */
  ticked?: string[];
  /** Fill in the blanks: what was in each blank, as sent. */
  filled?: string[];
  /** Matching, order, sort, click the picture: what was placed, as sent. */
  given?: PlacedGiven;
  /** A number answer as sent (plain form and unit). */
  typed?: Reading;
  /** This answer made the skill proficient. */
  reached?: boolean;
  /** Right on a question answered wrong earlier in this sitting (the Quest look's comeback line). */
  comeback?: boolean;
};

/** Fill in the blanks: every blank has something in it (a dropdown chosen). */
function blanksFilled(card: { blanks?: unknown[] | null }, fills: string[]) {
  const n = card.blanks?.length ?? 0;
  return n > 0 && Array.from({ length: n }, (_, i) => (fills[i] ?? "").trim() !== "").every(Boolean);
}

export function formatSeconds(ms: number) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${s % 60} s`;
}

function speedText(f: AnswerFeedback) {
  if (f.responseMs === null) return null;
  const base = `Answered in ${formatSeconds(f.responseMs)}`;
  if (f.previousResponseMs === null) return `${base}.`;
  const diff = f.previousResponseMs - f.responseMs;
  if (Math.abs(diff) < 1000) return `${base}, about the same as last time.`;
  return `${base}, ${formatSeconds(Math.abs(diff))} ${diff > 0 ? "faster" : "slower"} than last time.`;
}

/** An answer as it's sent: one of these, by the question's type. */
export type SentAnswer = {
  choice: string | null;
  /** All that apply: the boxes ticked, in the order shown. */
  boxes: string[] | null;
  /** Fill in the blanks: one text per blank, in order. */
  blanks: string[] | null;
  /** Matching, order, sort, click the picture. */
  placed: PlacedGiven | null;
  /** A number and its unit. */
  reading: Reading | null;
};

const NOTHING: SentAnswer = { choice: null, boxes: null, blanks: null, placed: null, reading: null };

/** What the student has picked, ticked, typed or placed on the question so far. */
export function useCardAnswer() {
  const [selected, setSelected] = useState<string | null>(null);
  // All that apply: the ticked boxes.
  const [ticked, setTicked] = useState<string[]>([]);
  // Fill in the blanks: what's in each blank.
  const [fills, setFills] = useState<string[]>([]);
  // Matching, order, sort, click the picture: what's placed so far.
  const [given, setGiven] = useState<PlacedGiven | null>(null);
  // A number question's boxes (docs/number-and-picture-questions-design.md).
  const [typed, setTyped] = useState<TypedAnswer>(EMPTY_ANSWER);
  const reset = useCallback(() => {
    setSelected(null);
    setTicked([]);
    setFills([]);
    setGiven(null);
    setTyped(EMPTY_ANSWER);
  }, []);
  return useMemo(() => {
    /** The whole answer, ready to send; null while it isn't whole (or a number can't be read). */
    const read = (card: Card): SentAnswer | null => {
      if (isPlaced(card.answerType)) {
        return card.ask && given && leftToPlace(card.answerType, card.ask, given) === 0 ? { ...NOTHING, placed: given } : null;
      }
      if (card.answerType === "blanks") {
        return blanksFilled(card, fills) ? { ...NOTHING, blanks: (card.blanks ?? []).map((_, i) => fills[i] ?? "") } : null;
      }
      if (card.answerType === "number") {
        const reading = readAnswer(typed, card.asksUnit);
        return reading ? { ...NOTHING, reading } : null;
      }
      if (card.answerType === "choices") {
        const boxes = card.choices.flatMap((c) => (ticked.includes(c.id) ? [c.id] : []));
        return boxes.length ? { ...NOTHING, boxes } : null;
      }
      return selected ? { ...NOTHING, choice: selected } : null;
    };
    return { selected, setSelected, ticked, setTicked, fills, setFills, given, setGiven, typed, setTyped, reset, read };
  }, [selected, ticked, fills, given, typed, reset]);
}

/** The question and its answer boxes, open or checked. */
export function CardBody({
  shown,
  answer,
  done,
  pending,
  onEnter,
  motion = false,
}: {
  shown: Shown;
  answer: ReturnType<typeof useCardAnswer>;
  /** Checked: the boxes are closed and marked. */
  done: boolean;
  pending: boolean;
  /** Enter in a box checks the answer. */
  onEnter?: () => void;
  /** The Quest look's pop and shake. */
  motion?: boolean;
}) {
  const { selected, setSelected, ticked, setTicked, fills, setFills, given, setGiven, typed, setTyped } = answer;
  return (
    <>
      <div className="side-question">
      {shown.passage && <PassageView key={shown.passage.id} html={shown.passage.html} fold className="mb-4" />}
      {shown.answerType === "blanks" ? (
        <div className="text-xl leading-10 text-slate-900 sm:text-2xl sm:leading-11" data-testid="prompt">
          <BlanksText
            html={shown.promptHtml}
            text={shown.prompt}
            pictures={shown.pictures}
            layout={shown.blanks ?? []}
            values={done ? (shown.filled ?? fills) : fills}
            onChange={(i, v) => setFills((old) => {
              const next = [...old];
              next[i] = v;
              return next;
            })}
            onEnter={onEnter}
            disabled={done || pending}
            results={shown.feedback?.blanks?.results}
            shown={shown.feedback?.blanks?.shown}
            className="q-rich"
          />
        </div>
      ) : (
      <div className="text-xl leading-normal text-slate-900 sm:text-2xl sm:leading-normal sideways:text-lg" data-testid="prompt">
        <QuestionText text={shown.prompt} html={shown.promptHtml} pictures={shown.pictures} className="whitespace-pre-wrap" />
      </div>
      )}
      </div>
      {shown.answerType === "blanks" ? null : isPlaced(shown.answerType) ? (
        shown.ask && (
          <PlacedAnswer
            key={shown.itemId}
            type={shown.answerType}
            ask={shown.ask}
            given={done ? (shown.given ?? given) : given}
            onChange={setGiven}
            disabled={done || pending}
            marks={shown.feedback?.placed ?? null}
            pictures={shown.pictures}
          />
        )
      ) : shown.answerType === "number" ? (
        <div className="side-answers mt-5">
          <NumberAnswerInput
            value={typed}
            onChange={setTyped}
            asksUnit={shown.asksUnit}
            disabled={done || pending}
            onEnter={onEnter}
          />
        </div>
      ) : (
      <fieldset className="side-answers mt-5" disabled={done || pending}>
        {shown.answerType === "choices" ? (
          <legend className="mb-2 text-sm text-slate-600" data-testid="select-all">
            {SELECT_ALL}
          </legend>
        ) : (
          <legend className="sr-only">Choose an answer</legend>
        )}
        <div className="space-y-2">
          {shown.choices.map((c, i) => {
            const f = shown.feedback;
            const multi = shown.answerType === "choices";
            const isSelected = multi ? (shown.ticked ?? ticked).includes(c.id) : (shown.selected ?? selected) === c.id;
            const isCorrect = multi ? Boolean(f?.choices?.correctChoiceIds.includes(c.id)) : f?.correctChoiceId === c.id;
            // The Quest look's motion: a quick pop on a right answer, a gentle
            // shake on a wrong one; none with reduced motion (the words stay).
            const pop =
              motion && f && isSelected ? (isCorrect ? " motion-safe:animate-[quest-pop_400ms_ease-out]" : " motion-safe:animate-[quest-shake_400ms_ease-in-out]") : "";
            const tone = f ? (isCorrect ? "answer-right" : isSelected ? "answer-wrong" : "answer-other") : isSelected ? "answer-on" : "";
            return (
              <label key={c.id} className={`answer ${tone}${pop}${isSelected && f?.choiceFeedback?.[c.id] ? " flex-wrap" : ""}`}>
                {multi ? (
                  <input
                    type="checkbox"
                    value={c.id}
                    checked={isSelected}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setTicked((all) => (on ? [...all.filter((x) => x !== c.id), c.id] : all.filter((x) => x !== c.id)));
                    }}
                    className="sr-only"
                  />
                ) : (
                  <input
                    type="radio"
                    name={`choice-${shown.itemId}`}
                    value={c.id}
                    checked={isSelected}
                    onChange={() => setSelected(c.id)}
                    className="sr-only"
                  />
                )}
                <span className={`answer-letter ${multi ? "rounded-md" : "rounded-full"}`}>
                  {LETTERS[i]}
                </span>
                <span className="min-w-0 flex-1 text-lg leading-normal">
                  <QuestionText as="span" text={c.body} html={c.body_html} pictures={shown.pictures} className="whitespace-pre-wrap text-slate-900" label="Picture in the choice" />
                </span>
                {f && isCorrect && <span className="text-sm font-bold text-accent-700">Correct answer</span>}
                {f && isSelected && !isCorrect && <span className="text-sm font-bold text-red-700">Your answer</span>}
                {f && isSelected && <PickedFeedback said={f.choiceFeedback?.[c.id]} />}
              </label>
            );
          })}
        </div>
      </fieldset>
      )}
    </>
  );
}

export function Feedback({
  feedback: f,
  choices,
  answerType,
  objectiveTitle,
  overallPct,
  reached,
  salty,
}: {
  feedback: AnswerFeedback;
  choices: { id: string }[];
  answerType: Shown["answerType"];
  objectiveTitle: string;
  overallPct: number | null;
  reached: boolean;
  /** Salty's reaction (the Quest look only). */
  salty?: React.ReactNode;
}) {
  const letter = LETTERS[choices.findIndex((c) => c.id === f.correctChoiceId)];
  const multi = f.choices ?? null;
  const o = f.objective;
  const speed = speedText(f);
  return (
    <div className="side-feedback mt-5 space-y-4" role="status">
      <p className={`message items-center text-lg font-bold ${f.isCorrect ? "message-good text-accent-700" : "message-bad text-red-700"}`}>
        <MessageIcon kind={f.isCorrect ? "good" : "bad"} />
        <span data-testid="answer-result">
        {f.isCorrect
          ? "Correct!"
          : f.placed && isPlaced(answerType)
            ? `Not quite. ${marksLine(answerType, f.placed)}`
            : f.blanks
            ? blanksLine(f.blanks.results.filter(Boolean).length, f.blanks.results.length)
            : multi
            ? notQuiteLine(multi)
            : f.numberAnswer
              ? `${hintFor(f.offPart)} The answer: ${shownAnswerText(f.numberAnswer)}.`
              : `Not quite. The answer is ${letter}.`}
        </span>
      </p>
      {multi && !f.isCorrect && (
        <p className="text-sm font-medium text-accent-800" data-testid="right-answers">
          {answersLine(rightLetters(choices, multi.correctChoiceIds))}
        </p>
      )}
      {reached && <GoalReached skill={objectiveTitle} />}
      {salty}
      {speed && (
        <p className="text-sm text-slate-600" data-testid="speed-feedback">
          {speed}
        </p>
      )}
      {f.choiceFeedback && <p className="sr-only">{choices.flatMap((c) => f.choiceFeedback?.[c.id] ?? []).join(" ")}</p>}
      {f.explanation && (
        <div className="rounded-lg bg-slate-50 px-4 py-3 text-base">
          <QuestionText text={f.explanation} html={f.explanationHtml} pictures={f.explanationPictures} className="whitespace-pre-wrap text-slate-700" label="Picture in the explanation" />
        </div>
      )}
      {o && (
        <p className="text-sm text-slate-600" data-testid="objective-feedback">
          {reached ? null : o.mastered ? (
            <strong className="text-accent-700">You&rsquo;re proficient in {objectiveTitle}.</strong>
          ) : f.marks ? (
            <>
              <span className="font-medium text-slate-800">{objectiveTitle}:</span>{" "}
              {goalText(Math.max(1, moreRightNeeded(f.marks, f.marks.length)))}
            </>
          ) : (
            <>
              <span className="font-medium text-slate-800">{objectiveTitle}:</span>{" "}
              {Math.min(o.distinctAnswered, MASTERY_RULE.distinct)} of {MASTERY_RULE.distinct} different questions
              answered · {o.windowCorrect} of your last 10 correct (need {MASTERY_RULE.windowRequired})
            </>
          )}
          {overallPct !== null && <>{reached ? "" : " · "}Practice score {Math.round(overallPct)}%</>}
        </p>
      )}
    </div>
  );
}
