"use client";

import { askConfirm, tell } from "@/app/ui/confirm";
import Link from "next/link";
import { useActionState, useCallback, useId, useRef, useState } from "react";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import { skillPath } from "@/lib/paths";
import { saveQuestion } from "@/lib/question-bank-actions";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { NumberAnswerFields } from "@/app/ui/number-answer-fields";
import { BlankFields } from "@/app/ui/blank-fields";
import { BLANKS_PARTS, CHOICES_PARTS, PartialPoints } from "@/app/ui/partial-points";
import { blankFromWord, type BlankSpec } from "@/lib/blanks-answer";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { PictureCard } from "@/app/ui/picture-text-field";
import { QuestionRichField } from "@/app/ui/question-rich-field";
import { usePictureUploads } from "@/app/ui/use-picture-uploads";
import type { NumberSpec } from "@/lib/number-answer";
import { pictureIds, pictureMarker, textParts, type EditorPicture } from "@/lib/question-pictures";
import { choicePlainFromRich, richFromPlain } from "@/lib/question-rich";
import { CHOICE_LETTERS, LONG_CHOICE_LIST, MAX_CHOICES } from "@/lib/choice-letters";
import { NO_FORM } from "@/lib/choices-answer";

const MIN_CHOICES = 2;
type AnswerType = "choice" | "choices" | "number" | "blanks";
const TYPE_LABEL: Record<AnswerType, string> = { choice: "One answer", choices: "All that apply", number: "Number", blanks: "Fill in the blanks" };
const letters = CHOICE_LETTERS;

/** A choice's words, and its picture (shown above the words) if it has one. */
type Choice = { key: number; body: string; picture: string | null; /** The words as rich text (Short level), without the picture. */ html: string };

/** A saved choice as the editor holds it: "[[picture:…]]\nwords" → its picture and its words. */
function choiceOf(key: number, saved: string, savedHtml: string | null = null): Choice {
  const parts = textParts(saved);
  const picture = parts.find((p) => p.kind === "picture");
  const words = parts.flatMap((p) => (p.kind === "text" ? [p.text] : [])).join("\n");
  const body = picture ? words : saved;
  const html = savedHtml ? savedHtml.replace(/<div data-picture="[^"]*"><\/div>/g, "") : richFromPlain(body, "short");
  return { key, body, picture: picture?.kind === "picture" ? picture.id : null, html };
}

const choiceText = (c: Choice) => (c.picture ? [pictureMarker(c.picture), c.body.trim()].filter(Boolean).join("\n") : c.body);
/** The rich choice as saved: its picture (by id) first, then its words. */
const choiceHtml = (c: Choice) => (c.picture ? `<div data-picture="${c.picture}"></div>` : "") + c.html;

type EditorProps = {
  questionId: string | null;
  /** The class the teacher is working in: saving and Cancel return to the skill there. */
  courseId: string;
  objectiveId: string;
  /** Skills in this class the question can move to (shown when editing). */
  objectives: { id: string; label: string }[];
  initial?: {
    prompt: string;
    /** The rich versions (R1b), when there are any. */
    promptHtml?: string | null;
    explanationHtml?: string | null;
    choicesHtml?: (string | null)[];
    choices: string[];
    correctIndex: number | null;
    explanation: string;
    shuffleChoices: boolean;
    answerType?: AnswerType;
    number?: NumberSpec | null;
    /** All that apply: the right choices' positions (1-based). */
    correctSet?: number[];
    /** Fill in the blanks: each blank, in order. */
    blanks?: BlankSpec[];
    partPoints?: boolean;
  };
  status: "draft" | "active" | "archived" | null;
  /** The teacher's own folder for new pictures. */
  teacherId: string;
  /** The question's pictures, with links (editing). */
  initialPictures?: EditorPicture[];
  /** Opened after the question saved but its pictures didn't. */
  picturesFailed?: boolean;
  /** Shared passages (K5): the skill's passages, and the one this question is about. */
  passages?: { id: string; title: string }[];
  passageId?: string | null;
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
  teacherId,
  initialPictures = [],
  picturesFailed = false,
  passages = [],
  passageId = null,
  onSubmit,
}: EditorProps & { onSubmit: () => void }) {
  const id = useId();
  const pictures = usePictureUploads(initialPictures, teacherId);
  const choicePictureInput = useRef<HTMLInputElement>(null);
  const choiceForPicture = useRef<number | null>(null);
  const [state, action, pending] = useActionState(
    saveQuestion.bind(null, questionId),
    undefined,
  );
  // Stable keys for the choice inputs; new choices get keys from MAX_CHOICES up.
  const nextKey = useRef(MAX_CHOICES);

  const [prompt, setPrompt] = useState(initial?.prompt ?? "");
  const [promptHtml, setPromptHtml] = useState(initial?.promptHtml ?? "");
  // Fill in the blanks: the blanks' keys in the question's order, and each one's answers.
  const [blankKeys, setBlankKeys] = useState<string[]>([]);
  const [blankSpecs, setBlankSpecs] = useState<Record<string, BlankSpec>>(() =>
    Object.fromEntries((initial?.blanks ?? []).map((b, i) => [`b${i + 1}`, b])),
  );
  const onBlankKeys = useCallback((keys: string[]) => setBlankKeys((old) => (old.join() === keys.join() ? old : keys)), []);
  const [explanation, setExplanation] = useState(initial?.explanation ?? "");
  const [targetObjective, setTargetObjective] = useState(objectiveId);
  const [passage, setPassage] = useState(passageId && passages.some((p) => p.id === passageId) ? passageId : "");
  // "Save and add a question" on a new passage: the page can first draw with
  // the skill's passages from before it was saved, then again with it. Pick it
  // once it's there, unless the teacher has already chosen.
  const [passagePicked, setPassagePicked] = useState(passage !== "");
  if (!passagePicked && passageId && passages.some((p) => p.id === passageId)) {
    setPassagePicked(true);
    setPassage(passageId);
  }
  const [choices, setChoices] = useState<Choice[]>(() =>
    (initial?.choices.length ? initial.choices : ["", "", "", ""]).map((body, key) => choiceOf(key, body, initial?.choicesHtml?.[key] ?? null)),
  );
  const [shuffle, setShuffle] = useState(initial?.shuffleChoices ?? true);
  const [answerType, setAnswerType] = useState<AnswerType>(initial?.answerType ?? "choice");

  async function chooseType(next: AnswerType) {
    if (next === answerType) return;
    const filled = choices.filter((c) => c.body.trim()).length;
    // Choices aren't thrown away until saving; still, say so first.
    if ((next === "number" || next === "blanks") && answerType !== "number" && answerType !== "blanks" && filled > 0
        && !(await askConfirm({ message: `Switch to ${next === "number" ? "a number answer" : "fill in the blanks"}? Saving removes the ${filled} ${filled === 1 ? "choice" : "choices"}.`, action: "Switch" }))) return;
    // One answer <-> All that apply keeps what is marked right: the one right
    // choice becomes the first ticked box, and the first ticked box becomes the one.
    if (next === "choices" && answerType === "choice" && correct !== null && rightKeys.size === 0) {
      const key = choices[correct]?.key;
      if (key !== undefined) setRightKeys(new Set([key]));
    }
    if (next === "choice" && answerType === "choices") {
      const first = choices.findIndex((c) => rightKeys.has(c.key));
      setCorrect(first < 0 ? null : first);
    }
    setAnswerType(next);
  }
  // Index into `choices`. A new question starts with A marked correct: choices
  // are shuffled for students by default, so A is as good a place as any.
  const [correct, setCorrect] = useState<number | null>(
    initial ? (initial.correctIndex != null ? initial.correctIndex - 1 : null) : 0,
  );
  // All that apply: the right choices, by key (so removing a choice keeps the others).
  const [rightKeys, setRightKeys] = useState<Set<number>>(() => new Set((initial?.correctSet ?? []).map((p) => p - 1)));
  const rightPositions = choices.flatMap((c, i) => (rightKeys.has(c.key) ? [i + 1] : []));
  const multi = answerType === "choices";

  function updateChoice(index: number, html: string) {
    setChoices((all) => all.map((c, i) => (i === index ? { ...c, html, body: choicePlainFromRich(html) } : c)));
  }

  function setChoicePicture(index: number, picture: string | null) {
    const old = choices[index]?.picture;
    if (old && old !== picture) pictures.forget(old);
    setChoices((all) => all.map((c, i) => (i === index ? { ...c, picture } : c)));
  }

  function removeChoice(index: number) {
    const old = choices[index]?.picture;
    if (old) pictures.forget(old);
    const key = choices[index]?.key;
    setChoices((all) => all.filter((_, i) => i !== index));
    setRightKeys((all) => {
      const next = new Set(all);
      if (key !== undefined) next.delete(key);
      return next;
    });
    setCorrect((current) =>
      current === null || current === index ? null : current > index ? current - 1 : current,
    );
  }

  // The pictures in use, wherever they are; the form posts them with the question.
  const inUse = [
    ...pictureIds(prompt),
    ...(answerType === "choice" || answerType === "choices" ? choices.flatMap((c) => (c.picture ? [c.picture] : [])) : []),
    ...pictureIds(explanation),
  ];
  const uploading = pictures.busy(inUse);
  const pictureFailed = pictures.failed(inUse);

  return (
    <form action={action} onSubmit={onSubmit} className="space-y-6">
      <input type="hidden" name="pictures" value={JSON.stringify(pictures.saved(inUse))} />
      {picturesFailed && (
        <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          The question was saved, but its pictures weren&rsquo;t. Check them below and save again.
        </p>
      )}
      <input type="hidden" name="objectiveId" value={targetObjective} />
      <input type="hidden" name="course" value={courseId} />
      <input type="hidden" name="correct" value={correct === null ? "" : correct + 1} />
      <input type="hidden" name="answerType" value={answerType} />
      <input type="hidden" name="correctSet" value={rightPositions.join(",")} />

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

      {passages.length > 0 &&
        (targetObjective === objectiveId ? (
          <div>
            <label htmlFor={`${id}-passage`} className="block text-sm font-medium text-slate-700">
              Passage
            </label>
            <select
              id={`${id}-passage`}
              name="passage"
              value={passage}
              onChange={(e) => {
                setPassagePicked(true);
                setPassage(e.target.value);
              }}
              className={inputClass}
              data-testid="question-passage"
            >
              <option value="">None: this question stands on its own</option>
              {passages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-slate-500">Students see the passage with this question.</p>
          </div>
        ) : (
          <>
            <input type="hidden" name="passage" value="" />
            <p className="text-xs text-slate-500">Moving to another skill takes the question out of its passage.</p>
          </>
        ))}

      <div>
        <QuestionRichField
          name="prompt"
          label="Question"
          initialText={initial?.prompt ?? ""}
          initialHtml={initial?.promptHtml}
          onChange={(plain, html) => {
            setPrompt(plain);
            setPromptHtml(html);
          }}
          pictures={pictures}
          where="question"
          testId="question-prompt"
          blanks={{ onKeys: onBlankKeys, onWord: (key, word) => setBlankSpecs((all) => ({ ...all, [key]: blankFromWord(word) })), canAdd: answerType === "blanks", count: blankKeys.length }}
        />
      </div>

      <div role="radiogroup" aria-label="Answer type" className="segments max-w-full flex-wrap" data-testid="answer-type">
        {(["choice", "choices", "number", "blanks"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={answerType === t}
            onClick={() => chooseType(t)}
            className="segment"
            data-testid={`answer-type-${t}`}
          >
            {TYPE_LABEL[t]}
          </button>
        ))}
      </div>

      {answerType === "blanks" ? (
        <>
        <BlankFields
          keys={blankKeys}
          specs={blankSpecs}
          onSpec={(key, spec) => setBlankSpecs((all) => ({ ...all, [key]: spec }))}
          promptHtml={promptHtml}
          promptText={prompt}
        />
        <PartialPoints initial={initial?.partPoints ?? true} {...BLANKS_PARTS} />
        </>
      ) : answerType === "number" ? (
        <NumberAnswerFields initial={initial?.number ?? null} />
      ) : (
      <fieldset>
        <legend className="text-sm font-medium text-slate-700">Answer choices</legend>
        <p className="mt-0.5 text-sm text-slate-500">
          {multi ? "Tick every right answer (at least one). Students see \u201cSelect all that apply.\u201d" : "Select the correct answer."}{" "}
          {shuffle
            ? "Students see the choices in a random order."
            : "Students see the choices in this order."}
        </p>
        <ol className="mt-3 space-y-2">
          {choices.map((choice, index) => (
            <li key={choice.key} className="space-y-2">
              <div className="flex items-center gap-3">
              <input type="hidden" name="choice" value={choiceText(choice)} />
              <input type="hidden" name="choice_html" value={choiceHtml(choice)} />
              {multi ? (
                <input
                  type="checkbox"
                  // Not one of the form's own fields (the hidden "correctSet" posts the
                  // ticks): React resets a form after a save that fails, and that would
                  // put the box back to how it was first drawn while its tick still counts.
                  form={NO_FORM}
                  aria-label={`Choice ${letters[index]} is right`}
                  checked={rightKeys.has(choice.key)}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setRightKeys((all) => {
                      const next = new Set(all);
                      if (on) next.add(choice.key);
                      else next.delete(choice.key);
                      return next;
                    });
                  }}
                  className="size-4 shrink-0 accent-accent-600"
                  data-testid={`right-${letters[index]}`}
                />
              ) : (
                <input
                  type="radio"
                  name="correct-choice"
                  form={NO_FORM}
                  aria-label={`Choice ${letters[index]} is correct`}
                  checked={correct === index}
                  onChange={() => setCorrect(index)}
                  className="size-4 shrink-0 [--check:var(--color-accent-600)]"
                />
              )}
              <span className="w-4 shrink-0 text-sm font-medium text-slate-500">{letters[index]}</span>
              <div className={`min-w-0 flex-1 ${(multi ? rightKeys.has(choice.key) : correct === index) ? "[&>div>div.group]:border-accent-500" : ""}`}>
                <FullEditor
                  label={`Choice ${letters[index]}`}
                  hideLabel
                  level="short"
                  singleLine
                  compact
                  maxLength={5000}
                  value={choice.html}
                  placeholder={choice.picture ? "Words with the picture (optional)" : undefined}
                  onChange={(html) => updateChoice(index, html)}
                  testId={`choice-${letters[index]}`}
                />
              </div>
              {!choice.picture && (
                <button
                  type="button"
                  onClick={() => {
                    choiceForPicture.current = index;
                    choicePictureInput.current?.click();
                  }}
                  aria-label={`Add a picture to choice ${letters[index]}`}
                  className="shrink-0 rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
                >
                  Picture
                </button>
              )}
              <button
                type="button"
                onClick={() => removeChoice(index)}
                disabled={choices.length <= MIN_CHOICES}
                aria-label={`Remove choice ${letters[index]}`}
                className="shrink-0 rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100 disabled:invisible"
              >
                Remove
              </button>
              </div>
              {choice.picture && (
                <div className="ml-11">
                  <PictureCard
                    n={0}
                    where={`choice ${letters[index]}`}
                    picture={pictures.pictures[choice.picture]}
                    first
                    last
                    onAlt={(alt) => pictures.setAlt(choice.picture!, alt)}
                    onRetry={() => pictures.retry(choice.picture!)}
                    onReplace={() => {
                      choiceForPicture.current = index;
                      choicePictureInput.current?.click();
                    }}
                    onRemove={() => setChoicePicture(index, null)}
                  />
                </div>
              )}
            </li>
          ))}
        </ol>
        <input
          ref={choicePictureInput}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className="sr-only"
          tabIndex={-1}
          // Opened by a choice's "Picture" button.
          aria-hidden="true"
          data-testid="picture-file-choice"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            const index = choiceForPicture.current;
            if (!file || index === null) return;
            const added = pictures.add(file);
            if (!added) {
              void tell("That picture can't be used. Use a PNG, JPEG, GIF or WebP file under 10 MB.");
              return;
            }
            const old = choices[index]?.picture;
            if (old) {
              const alt = pictures.pictures[old]?.alt;
              if (alt) pictures.setAlt(added, alt);
            }
            setChoicePicture(index, added);
          }}
        />
        {choices.length < MAX_CHOICES && (
          <button
            type="button"
            onClick={() => {
              const key = nextKey.current++;
              setChoices((all) => [...all, { key, body: "", picture: null, html: "" }]);
            }}
            className={`${secondaryButtonClass} mt-3`}
          >
            Add choice
          </button>
        )}
        {choices.length > LONG_CHOICE_LIST && (
          <p className="mt-2 text-xs text-slate-500" data-testid="long-choice-list">
            Long lists are harder to read; most questions use 4 or 5.
          </p>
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
        {multi && (
          <div className="mt-3">
            <PartialPoints initial={initial?.partPoints ?? true} {...CHOICES_PARTS} />
          </div>
        )}
      </fieldset>
      )}

      <div>
        <QuestionRichField
          name="explanation"
          label="Explanation (optional)"
          initialText={initial?.explanation ?? ""}
          initialHtml={initial?.explanationHtml}
          onChange={(plain) => setExplanation(plain)}
          pictures={pictures}
          where="explanation"
          testId="question-explanation"
        />
        <p className="mt-0.5 text-sm text-slate-500">Shown to students after they answer.</p>
      </div>

      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
      {(uploading || pictureFailed) && (
        <p className="text-sm text-slate-600" data-testid="picture-save-state" aria-live="polite">
          {uploading ? "Not saved yet: a picture is still uploading…" : "Not saved yet: a picture didn't upload. Retry it or remove it."}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {status === null || status === "draft" ? (
          <>
            <button type="submit" name="intent" value="activate" disabled={pending || uploading || pictureFailed} aria-busy={pending} className={primaryButtonClass}>
              {pending ? "Saving…" : "Save and activate"}
            </button>
            <button type="submit" name="intent" value="draft" disabled={pending || uploading || pictureFailed} aria-busy={pending} className={secondaryButtonClass}>
              Save as draft
            </button>
          </>
        ) : (
          <button type="submit" name="intent" value="draft" disabled={pending || uploading || pictureFailed} aria-busy={pending} className={primaryButtonClass}>
            {pending ? "Saving…" : "Save changes"}
          </button>
        )}
        <Link href={skillPath(courseId, objectiveId)} className="btn btn-plain">
          Cancel
        </Link>
      </div>
    </form>
  );
}
