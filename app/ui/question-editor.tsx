"use client";

import Link from "next/link";
import { useActionState, useId, useRef, useState } from "react";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import { skillPath } from "@/lib/paths";
import { saveQuestion } from "@/lib/question-bank-actions";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { NumberAnswerFields } from "@/app/ui/number-answer-fields";
import type { NumberSpec } from "@/lib/number-answer";

const MIN_CHOICES = 2;
const MAX_CHOICES = 6;
const letters = "ABCDEF";

type Choice = { key: number; body: string };

type EditorProps = {
  questionId: string | null;
  /** The class the teacher is working in: saving and Cancel return to the skill there. */
  courseId: string;
  objectiveId: string;
  /** Skills in this class the question can move to (shown when editing). */
  objectives: { id: string; label: string }[];
  initial?: {
    prompt: string;
    choices: string[];
    correctIndex: number | null;
    explanation: string;
    shuffleChoices: boolean;
    answerType?: "choice" | "number";
    number?: NumberSpec | null;
  };
  status: "draft" | "active" | "archived" | null;
};

export function QuestionEditor(props: EditorProps) {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return <EditorFields key={generation} {...props} onSubmit={markSubmitted} />;
}

function EditorFields({
  questionId,
  courseId,
  objectiveId,
  objectives,
  initial,
  status,
  onSubmit,
}: EditorProps & { onSubmit: () => void }) {
  const id = useId();
  const [state, action, pending] = useActionState(
    saveQuestion.bind(null, questionId),
    undefined,
  );
  // Stable keys for the choice inputs; new choices get keys from MAX_CHOICES up.
  const nextKey = useRef(MAX_CHOICES);

  const [prompt, setPrompt] = useState(initial?.prompt ?? "");
  const [explanation, setExplanation] = useState(initial?.explanation ?? "");
  const [targetObjective, setTargetObjective] = useState(objectiveId);
  const [choices, setChoices] = useState<Choice[]>(() =>
    (initial?.choices.length ? initial.choices : ["", "", "", ""]).map((body, key) => ({ key, body })),
  );
  const [shuffle, setShuffle] = useState(initial?.shuffleChoices ?? true);
  const [answerType, setAnswerType] = useState<"choice" | "number">(initial?.answerType ?? "choice");

  function chooseType(next: "choice" | "number") {
    if (next === answerType) return;
    const filled = choices.filter((c) => c.body.trim()).length;
    // Choices aren't thrown away until saving; still, say so first.
    if (next === "number" && filled > 0 && !window.confirm(`Switch to a number answer? Saving removes the ${filled} ${filled === 1 ? "choice" : "choices"}.`)) return;
    setAnswerType(next);
  }
  // Index into `choices`. A new question starts with A marked correct: choices
  // are shuffled for students by default, so A is as good a place as any.
  const [correct, setCorrect] = useState<number | null>(
    initial ? (initial.correctIndex != null ? initial.correctIndex - 1 : null) : 0,
  );

  function updateChoice(index: number, body: string) {
    setChoices((all) => all.map((c, i) => (i === index ? { ...c, body } : c)));
  }

  function removeChoice(index: number) {
    setChoices((all) => all.filter((_, i) => i !== index));
    setCorrect((current) =>
      current === null || current === index ? null : current > index ? current - 1 : current,
    );
  }

  return (
    <form action={action} onSubmit={onSubmit} className="space-y-6">
      <input type="hidden" name="objectiveId" value={targetObjective} />
      <input type="hidden" name="course" value={courseId} />
      <input type="hidden" name="correct" value={correct === null ? "" : correct + 1} />
      <input type="hidden" name="answerType" value={answerType} />

      {questionId && objectives.length > 1 && (
        <div>
          <label htmlFor={`${id}-objective`} className="block text-sm font-medium text-slate-700">
            Skill
          </label>
          <select
            id={`${id}-objective`}
            value={targetObjective}
            onChange={(e) => setTargetObjective(e.target.value)}
            className={inputClass}
          >
            {objectives.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      )}

      <div>
        <label htmlFor={`${id}-prompt`} className="block text-sm font-medium text-slate-700">
          Question
        </label>
        <textarea
          id={`${id}-prompt`}
          name="prompt"
          rows={4}
          required
          maxLength={5000}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          className={inputClass}
        />
      </div>

      <div role="radiogroup" aria-label="Answer type" className="inline-flex rounded-lg border border-slate-300 p-0.5" data-testid="answer-type">
        {(["choice", "number"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={answerType === t}
            onClick={() => chooseType(t)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${answerType === t ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"}`}
            data-testid={`answer-type-${t}`}
          >
            {t === "choice" ? "Multiple choice" : "Number"}
          </button>
        ))}
      </div>

      {answerType === "number" ? (
        <NumberAnswerFields initial={initial?.number ?? null} />
      ) : (
      <fieldset>
        <legend className="text-sm font-medium text-slate-700">Answer choices</legend>
        <p className="mt-0.5 text-sm text-slate-500">
          Select the correct answer.{" "}
          {shuffle
            ? "Students see the choices in a random order."
            : "Students see the choices in this order."}
        </p>
        <ol className="mt-3 space-y-2">
          {choices.map((choice, index) => (
            <li key={choice.key} className="flex items-center gap-3">
              <input
                type="radio"
                name="correct-choice"
                aria-label={`Choice ${letters[index]} is correct`}
                checked={correct === index}
                onChange={() => setCorrect(index)}
                className="size-4 shrink-0 [--check:var(--color-accent-600)]"
              />
              <span className="w-4 shrink-0 text-sm font-medium text-slate-500">{letters[index]}</span>
              <input
                type="text"
                name="choice"
                aria-label={`Choice ${letters[index]}`}
                required
                maxLength={1000}
                value={choice.body}
                onChange={(e) => updateChoice(index, e.target.value)}
                className={`${inputClass} mt-0 ${correct === index ? "border-accent-500" : ""}`}
              />
              <button
                type="button"
                onClick={() => removeChoice(index)}
                disabled={choices.length <= MIN_CHOICES}
                aria-label={`Remove choice ${letters[index]}`}
                className="shrink-0 rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100 disabled:invisible"
              >
                Remove
              </button>
            </li>
          ))}
        </ol>
        {choices.length < MAX_CHOICES && (
          <button
            type="button"
            onClick={() => {
              const key = nextKey.current++;
              setChoices((all) => [...all, { key, body: "" }]);
            }}
            className={`${secondaryButtonClass} mt-3`}
          >
            Add choice
          </button>
        )}
        <label className="mt-4 flex items-start gap-3 text-sm text-slate-700">
          <input
            type="checkbox"
            name="shuffle"
            checked={shuffle}
            onChange={(e) => setShuffle(e.target.checked)}
            className="mt-0.5 size-4 shrink-0 accent-brand-600"
          />
          <span>
            <span className="font-medium">Shuffle answer choices</span>
            <span className="block text-slate-500">
              Turn off for choices that must stay in order, such as &ldquo;All of the above&rdquo;.
            </span>
          </span>
        </label>
      </fieldset>
      )}

      <div>
        <label htmlFor={`${id}-explanation`} className="block text-sm font-medium text-slate-700">
          Explanation <span className="font-normal text-slate-400">(optional)</span>
        </label>
        <p className="mt-0.5 text-sm text-slate-500">Shown to students after they answer.</p>
        <textarea
          id={`${id}-explanation`}
          name="explanation"
          rows={3}
          maxLength={5000}
          value={explanation}
          onChange={(e) => setExplanation(e.target.value)}
          className={inputClass}
        />
      </div>

      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {status === null || status === "draft" ? (
          <>
            <button type="submit" name="intent" value="activate" disabled={pending} className={primaryButtonClass}>
              {pending ? "Saving…" : "Save and activate"}
            </button>
            <button type="submit" name="intent" value="draft" disabled={pending} className={secondaryButtonClass}>
              Save as draft
            </button>
          </>
        ) : (
          <button type="submit" name="intent" value="draft" disabled={pending} className={primaryButtonClass}>
            {pending ? "Saving…" : "Save changes"}
          </button>
        )}
        <Link href={skillPath(courseId, objectiveId)} className="text-sm font-medium text-slate-600 hover:text-slate-900">
          Cancel
        </Link>
      </div>
    </form>
  );
}
