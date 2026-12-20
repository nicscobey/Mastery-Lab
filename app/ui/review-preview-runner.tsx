"use client";

import { QuestionText } from "@/app/ui/question-text";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { Card } from "@/app/ui/card";
import { EMPTY_ANSWER, NumberAnswerInput, readAnswer, type TypedAnswer } from "@/app/ui/number-answer-input";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { ProgressBar } from "@/app/ui/progress-bar";
import { StudentTools } from "@/app/ui/student-tools/student-tools";
import { MASTERY_RULE } from "@/lib/mastery-rule";
import { checkNumber, hintFor, shownAnswerText, shownOf, type OffPart } from "@/lib/number-answer";
import type { SheetId } from "@/lib/reference-sheets/registry";
import type { PreviewQuestion, ReviewPreview } from "@/lib/reviews";
import { CHOICE_LETTERS } from "@/lib/choice-letters";
import { BlanksText } from "@/app/ui/blanks-text";
import { blanksLine, checkBlanks, layoutOf, shownAnswer, type BlankLayout } from "@/lib/blanks-answer";
import { answersLine, notQuiteLine, rightLetters, SELECT_ALL, tickCounts } from "@/lib/choices-answer";

// The teacher's "Try it" preview: the practice screen students see, run
// entirely in the browser. Nothing is saved, there's no full screen, and no
// class is affected. Dealing approximates the real loop (unmastered
// objectives in turn, every 4th card from a mastered one, no repeat within
// 5 cards); mastery uses the same rule as the database.

const LETTERS = CHOICE_LETTERS;

type Answer = { questionId: string; correct: boolean };
type DealtCard = {
  objectiveId: string;
  question: PreviewQuestion;
  choices: { id: string; body: string; body_html?: string | null }[];
  /** Fill in the blanks: the boxes, dropdown options shuffled when the teacher asked. */
  layout: BlankLayout[] | null;
};

function isMastered(answers: Answer[]) {
  const distinct = new Set(answers.map((a) => a.questionId)).size;
  const right = (n: number) => answers.slice(-n).filter((a) => a.correct).length;
  return (
    distinct >= MASTERY_RULE.distinct &&
    answers.length >= MASTERY_RULE.window &&
    right(MASTERY_RULE.window) >= MASTERY_RULE.windowRequired &&
    right(MASTERY_RULE.recent) >= MASTERY_RULE.recentRequired
  );
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function ReviewPreviewRunner({
  preview,
  assignment = null,
  exitHref,
}: {
  preview: ReviewPreview;
  /** Opened from a period: that period's reference sheets. */
  assignment?: { assignmentId: string; classId: string; sheets: SheetId[] } | null;
  /** Back to the practice page, or to the period it was opened from. */
  exitHref: string;
}) {
  const objectives = useMemo(() => preview.objectives.filter((o) => o.questions.length > 0), [preview]);
  // The tools' side-by-side dock makes room by padding this area.
  const areaRef = useRef<HTMLDivElement>(null);
  const [answers, setAnswers] = useState<Record<string, Answer[]>>({});
  const [recent, setRecent] = useState<string[]>([]);
  const [dealt, setDealt] = useState(0);
  const [turn, setTurn] = useState(0);
  const [card, setCard] = useState<DealtCard | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  // All that apply: the ticked boxes.
  const [ticked, setTicked] = useState<string[]>([]);
  const [typed, setTyped] = useState<TypedAnswer>(EMPTY_ANSWER);
  // Fill in the blanks: what's in each blank, and the check.
  const [fills, setFills] = useState<string[]>([]);
  const [blankCheck, setBlankCheck] = useState<ReturnType<typeof checkBlanks> | null>(null);
  const [result, setResult] = useState<{ isCorrect: boolean; offPart: OffPart | null } | null>(null);
  const [checked, setChecked] = useState(false);
  const [tally, setTally] = useState({ answered: 0, correct: 0 });

  const mastered = (id: string) => isMastered(answers[id] ?? []);
  const masteredCount = objectives.filter((o) => mastered(o.id)).length;
  const overallPct = objectives.length ? (100 * masteredCount) / objectives.length : 0;

  function deal() {
    const open = objectives.filter((o) => !mastered(o.id));
    const done = objectives.filter((o) => mastered(o.id));
    const reviewTurn = done.length > 0 && (open.length === 0 || (dealt + 1) % 4 === 0);
    const pool = reviewTurn ? done : open;
    const objective = pool[turn % pool.length];
    const fresh = objective.questions.filter((q) => !recent.includes(q.id));
    const choices = fresh.length > 0 ? fresh : objective.questions;
    const question = choices[Math.floor(Math.random() * choices.length)];
    setCard({
      objectiveId: objective.id,
      question,
      choices: question.shuffleChoices ? shuffle(question.choices) : question.choices,
      layout: question.blanks
        ? layoutOf(question.blanks).map((l, i) => (l.options && question.blanks?.[i].shuffle ? { ...l, options: shuffle(l.options) } : l))
        : null,
    });
    setFills([]);
    setBlankCheck(null);
    setRecent((r) => [...r, question.id].slice(-5));
    setDealt((d) => d + 1);
    setTurn((t) => t + 1);
    setSelected(null);
    setTicked([]);
    setTyped(EMPTY_ANSWER);
    setResult(null);
    setChecked(false);
  }

  function check() {
    if (!card) return;
    const spec = card.question.number;
    // A number question: the same check the database runs (lib/number-answer.ts).
    const reading = spec ? readAnswer(typed, Boolean(spec.unit)) : null;
    const rightSet = card.question.correctChoiceIds;
    const specs = card.question.blanks;
    if (specs) {
      const given = specs.map((_, i) => fills[i] ?? "");
      if (given.some((g) => !g.trim())) return;
      const c = checkBlanks(specs, given);
      setBlankCheck(c);
      setAnswers((a) => ({
        ...a,
        [card.objectiveId]: [...(a[card.objectiveId] ?? []), { questionId: card.question.id, correct: c.isCorrect }],
      }));
      setTally((t) => ({ answered: t.answered + 1, correct: t.correct + (c.isCorrect ? 1 : 0) }));
      setChecked(true);
      return;
    }
    if (spec ? !reading : rightSet ? ticked.length === 0 : !selected) return;
    const verdict = spec && reading ? checkNumber(spec, reading.plain, reading.unit) : null;
    setResult(verdict);
    // All that apply: right only when exactly the right boxes are ticked (as practice counts it).
    const counts = rightSet ? tickCounts(ticked, rightSet) : null;
    const correct = verdict
      ? verdict.isCorrect
      : counts
        ? counts.rightTicked === counts.rightTotal && counts.wrongTicked === 0
        : selected === card.question.correctChoiceId;
    setAnswers((a) => ({
      ...a,
      [card.objectiveId]: [...(a[card.objectiveId] ?? []), { questionId: card.question.id, correct }],
    }));
    setTally((t) => ({ answered: t.answered + 1, correct: t.correct + (correct ? 1 : 0) }));
    setChecked(true);
  }

  function restart() {
    setAnswers({});
    setRecent([]);
    setDealt(0);
    setTurn(0);
    setCard(null);
    setTally({ answered: 0, correct: 0 });
  }

  const exit = (
    <Link href={exitHref} className={secondaryButtonClass}>
      Exit preview
    </Link>
  );

  return (
    <div ref={areaRef} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold text-slate-900">Preview: {preview.title}</h1>
          <p className="mt-1 text-sm text-slate-600" data-testid="preview-tally">
            {tally.answered} answered, {tally.correct} right · proficient in {masteredCount} of {objectives.length}{" "}
            skills
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <StudentTools
            item={`preview:${preview.id}`}
            sheetIds={assignment?.sheets ?? preview.sheets}
            calculator={preview.calculator}
            container={areaRef}
          />
          {tally.answered > 0 && (
            <button type="button" onClick={restart} className={secondaryButtonClass}>
              Start over
            </button>
          )}
          {exit}
        </div>
      </div>

      <p className="rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900" data-testid="preview-note">
        This is what students see. Nothing is saved, and no class is affected. Students also have to stay in full
        screen, and leaving mid-question voids that card.
        {preview.status === "draft" && " This practice is still a draft."}
      </p>

      {objectives.length === 0 ? (
        <Card className="p-6">
          <p className="text-slate-700">
            None of this practice&rsquo;s skills have active questions yet, so there&rsquo;s nothing to preview.
          </p>
        </Card>
      ) : !card ? (
        <Card className="p-6 text-center">
          <h2 className="text-lg font-semibold text-slate-900">Try this practice as a student</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">{MASTERY_RULE.sentence}</p>
          <button type="button" onClick={deal} className={`${primaryButtonClass} mt-5`}>
            Start preview
          </button>
        </Card>
      ) : (
        <Card className="p-6">
          <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
            {objectives.find((o) => o.id === card.objectiveId)?.title}
          </p>
          <div className="mt-2 text-lg text-slate-900" data-testid="preview-prompt">
            {card.layout && card.question.blanks ? (
              <BlanksText
                html={card.question.promptHtml}
                text={card.question.prompt}
                pictures={card.question.pictures}
                layout={card.layout}
                values={fills}
                onChange={(i, v) => setFills((old) => {
                  const next = [...old];
                  next[i] = v;
                  return next;
                })}
                onEnter={check}
                disabled={checked}
                results={blankCheck?.results}
                shown={blankCheck ? card.question.blanks.map(shownAnswer) : null}
              />
            ) : (
              <QuestionText text={card.question.prompt} html={card.question.promptHtml} pictures={card.question.pictures} className="whitespace-pre-wrap" />
            )}
          </div>
          {card.layout ? null : card.question.number ? (
            <div className="mt-5">
              <NumberAnswerInput value={typed} onChange={setTyped} asksUnit={Boolean(card.question.number.unit)} disabled={checked} onEnter={check} />
            </div>
          ) : (
          <fieldset className="mt-5" disabled={checked}>
            {card.question.correctChoiceIds ? (
              <legend className="mb-2 text-sm text-slate-600">{SELECT_ALL}</legend>
            ) : (
              <legend className="sr-only">Choose an answer</legend>
            )}
            <div className="space-y-2">
              {card.choices.map((c, i) => {
                const multi = card.question.correctChoiceIds;
                const isSelected = multi ? ticked.includes(c.id) : selected === c.id;
                const isCorrect = multi ? multi.includes(c.id) : c.id === card.question.correctChoiceId;
                const tone = checked
                  ? isCorrect
                    ? "border-accent-500 bg-accent-50"
                    : isSelected
                      ? "border-red-400 bg-red-50"
                      : "border-slate-200 opacity-70"
                  : isSelected
                    ? "border-brand-500 bg-brand-50"
                    : "border-slate-200 hover:border-slate-300 hover:bg-slate-50";
                return (
                  <label
                    key={c.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-lg border-2 px-4 py-3 transition-colors ${tone}`}
                  >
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
                        name={`preview-${card.question.id}-${dealt}`}
                        value={c.id}
                        checked={isSelected}
                        onChange={() => setSelected(c.id)}
                        className="sr-only"
                      />
                    )}
                    <span
                      className={`flex size-6 shrink-0 items-center justify-center ${multi ? "rounded-md" : "rounded-full"} text-xs font-semibold ${
                        isSelected || (checked && isCorrect) ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {LETTERS[i]}
                    </span>
                    <span className="min-w-0 flex-1">
                      <QuestionText as="span" text={c.body} html={c.body_html} pictures={card.question.pictures} className="whitespace-pre-wrap text-slate-900" label="Picture in the choice" />
                    </span>
                    {checked && isCorrect && <span className="text-sm font-medium text-accent-700">Correct answer</span>}
                    {checked && isSelected && !isCorrect && (
                      <span className="text-sm font-medium text-red-700">Your answer</span>
                    )}
                  </label>
                );
              })}
            </div>
          </fieldset>
          )}

          {!checked ? (
            <button
              type="button"
              onClick={check}
              disabled={
                card.layout
                  ? card.layout.some((_, i) => !(fills[i] ?? "").trim())
                  : card.question.number
                  ? !readAnswer(typed, Boolean(card.question.number.unit))
                  : card.question.correctChoiceIds
                    ? ticked.length === 0
                    : !selected
              }
              className={`${primaryButtonClass} mt-5`}
            >
              Check answer
            </button>
          ) : (
            <div className="mt-5 space-y-4" role="status">
              {blankCheck ? (
                <p className={`text-base font-semibold ${blankCheck.isCorrect ? "text-accent-700" : "text-red-700"}`}>
                  {blankCheck.isCorrect ? "Correct!" : blanksLine(blankCheck.right, blankCheck.total)}
                </p>
              ) : card.question.number && result ? (
                <p className={`text-base font-semibold ${result.isCorrect ? "text-accent-700" : "text-red-700"}`}>
                  {result.isCorrect
                    ? "Correct!"
                    : `${hintFor(result.offPart)} The answer: ${
                        card.question.number.answers[0] ? shownAnswerText(shownOf(card.question.number.answers[0], card.question.number.unit)) : ""
                      }.`}
                </p>
              ) : card.question.correctChoiceIds ? (
                <MultiResult choices={card.choices} ticked={ticked} right={card.question.correctChoiceIds} />
              ) : (
              <p
                className={`text-base font-semibold ${
                  selected === card.question.correctChoiceId ? "text-accent-700" : "text-red-700"
                }`}
              >
                {selected === card.question.correctChoiceId
                  ? "Correct!"
                  : `Not quite. The answer is ${LETTERS[card.choices.findIndex((c) => c.id === card.question.correctChoiceId)]}.`}
              </p>
              )}
              {card.question.explanation && (
                <div className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700">
                  <QuestionText text={card.question.explanation} html={card.question.explanationHtml} pictures={card.question.pictures} className="whitespace-pre-wrap" label="Picture in the explanation" />
                </div>
              )}
              <div className="max-w-sm">
                <p className="text-sm text-slate-600">
                  Overall proficiency: <strong className="text-slate-900">{Math.round(overallPct)}%</strong>
                </p>
                <div className="mt-1.5">
                  <ProgressBar value={overallPct} label={`Overall proficiency ${Math.round(overallPct)}%`} />
                </div>
              </div>
              <button type="button" onClick={deal} className={primaryButtonClass}>
                Next card
              </button>
            </div>
          )}
        </Card>
      )}

      {preview.objectives.some((o) => o.questions.length === 0) && (
        <p className="text-sm text-amber-700">
          Skipped (no active questions):{" "}
          {preview.objectives
            .filter((o) => o.questions.length === 0)
            .map((o) => o.title)
            .join(", ")}
          .
        </p>
      )}
    </div>
  );
}

/** All that apply, checked: "Correct!", or how far off and the right letters. */
function MultiResult({ choices, ticked, right }: { choices: { id: string }[]; ticked: string[]; right: string[] }) {
  const counts = tickCounts(ticked, right);
  const ok = counts.rightTicked === counts.rightTotal && counts.wrongTicked === 0;
  return (
    <>
      <p className={`text-base font-semibold ${ok ? "text-accent-700" : "text-red-700"}`}>{ok ? "Correct!" : notQuiteLine(counts)}</p>
      {!ok && <p className="text-sm font-medium text-accent-800">{answersLine(rightLetters(choices, right))}</p>}
    </>
  );
}
