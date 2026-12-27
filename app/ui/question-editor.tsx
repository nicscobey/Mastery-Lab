"use client";

import { askConfirm, tell } from "@/app/ui/confirm";
import Link from "next/link";
import { useCallback, useId, useRef, useState } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { KindField } from "@/app/ui/question-types";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import { questionBackPath, skillPath } from "@/lib/paths";
import { saveQuestion } from "@/lib/question-bank-actions";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { NumberAnswerFields } from "@/app/ui/number-answer-fields";
import { BlankFields } from "@/app/ui/blank-fields";
import { FeedbackField, FeedbackSwitch } from "@/app/ui/choice-feedback";
import { BLANKS_PARTS, CHOICES_PARTS, PartialPoints } from "@/app/ui/partial-points";
import { blankFromWord, newBlank, type BlankSpec } from "@/lib/blanks-answer";
import { DraftAsStudent, draftQuestion } from "@/app/ui/draft-as-student";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { GradedAnswerFields } from "@/app/ui/graded-answer-fields";
import { PlacedAnswerFields } from "@/app/ui/placed-answer-fields";
import { PictureCard } from "@/app/ui/picture-text-field";
import { useLeaving } from "@/app/ui/save-changes";
import { QuestionRichField } from "@/app/ui/question-rich-field";
import { usePictureUploads } from "@/app/ui/use-picture-uploads";
import type { NumberSpec } from "@/lib/number-answer";
import { pictureIds, pictureMarker, textParts, type EditorPicture } from "@/lib/question-pictures";
import { choicePlainFromRich, richFromPlain } from "@/lib/question-rich";
import type { ChoiceFeedback } from "@/lib/choice-feedback";
import { CHOICE_LETTERS, LONG_CHOICE_LIST, MAX_CHOICES } from "@/lib/choice-letters";
import { NO_FORM } from "@/lib/choices-answer";
import { isGraded, type GradedSpec, type GradedType } from "@/lib/graded-answers";
import { askedPicture, isPlaced, type PlacedSpec, type PlacedType } from "@/lib/placed-answers";
import { backParam, isTrueFalse, KIND_LABEL, TRUE_FALSE, type AnswerType, type QuestionBack, type QuestionKind } from "@/lib/question-types";
import { writeTestQuestion } from "@/lib/test-actions";

const MIN_CHOICES = 2;
/** Answer types whose fields hold what's typed themselves. */
type OwnFields = "number" | GradedType | PlacedType;
const keepsItsOwn = (kind: QuestionKind): kind is OwnFields => kind === "number" || isGraded(kind) || isPlaced(kind);
const letters = CHOICE_LETTERS;

/** A choice's words, and its picture (shown above the words) if it has one. */
type Choice = { key: number; body: string; picture: string | null; /** The words as rich text (Short level), without the picture. */ html: string; /** Feedback for a student who picks it. */ said: string };

/** A saved choice as the editor holds it: "[[picture:…]]\nwords" → its picture and its words. */
function choiceOf(key: number, saved: string, savedHtml: string | null = null, said = ""): Choice {
  const parts = textParts(saved);
  const picture = parts.find((p) => p.kind === "picture");
  const words = parts.flatMap((p) => (p.kind === "text" ? [p.text] : [])).join("\n");
  const body = picture ? words : saved;
  const html = savedHtml ? savedHtml.replace(/<div data-picture="[^"]*"><\/div>/g, "") : richFromPlain(body, "short");
  return { key, body, picture: picture?.kind === "picture" ? picture.id : null, html, said };
}

const choiceText = (c: Choice) => (c.picture ? [pictureMarker(c.picture), c.body.trim()].filter(Boolean).join("\n") : c.body);
/** The rich choice as saved: its picture (by id) first, then its words. */
const choiceHtml = (c: Choice) => (c.picture ? `<div data-picture="${c.picture}"></div>` : "") + c.html;

/** Writing for an assessment: the question goes on its list, and stays in it or in a skill. */
export type EditorTest = {
  testId: string;
  /** "quiz", "test"… */
  word: string;
  skills: { id: string; title: string }[];
  units: { id: string; title: string }[];
  /** Students can open the assessment: the question waits with the other changes. */
  held: boolean;
  /** Made: on the list (or, held, ready to go there). `problem`: made, but something with it wasn't saved. */
  onMade: (question: { id: string; prompt: string; points: number }, again: boolean, problem?: string) => void;
  onCancel: () => void;
};

type EditorProps = {
  /** Starts as this kind. */
  kind?: QuestionKind;
  /** Asks for the kind first ("Add and write another"). */
  choose?: boolean;
  /** Opened from a practice or an assessment: where Save and Cancel go. */
  back?: QuestionBack | null;
  test?: EditorTest;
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
    feedback?: ChoiceFeedback | null;
    /** A question the teacher grades, or one with things to place: its settings. */
    spec?: GradedSpec | PlacedSpec | null;
  };
  /** The class starts new questions with feedback for each answer on. */
  feedbackDefault?: boolean;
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
  return <EditorFields key={generation} {...props} onSubmit={markSubmitted} onLeave={markSubmitted} />;
}

function EditorFields({
  questionId,
  courseId,
  objectiveId,
  objectives,
  initial,
  feedbackDefault = false,
  status,
  teacherId,
  initialPictures = [],
  picturesFailed = false,
  passages = [],
  passageId = null,
  kind: firstKind,
  choose = false,
  back = null,
  test,
  onSubmit,
  onLeave,
}: EditorProps & { onSubmit: () => void; onLeave: () => void }) {
  const id = useId();
  const pictures = usePictureUploads(initialPictures, teacherId);
  const choicePictureInput = useRef<HTMLInputElement>(null);
  const choiceForPicture = useRef<number | null>(null);
  const [state, action, pending] = useActionState(
    async (previous: { error?: string } | undefined, formData: FormData): Promise<{ error?: string } | undefined> => {
      if (!test) return saveQuestion(questionId, previous, formData);
      const result = await writeTestQuestion(courseId, test.testId, test.held, undefined, formData);
      if (result?.question) test.onMade(result.question, formData.get("intent") === "again", result.error);
      return result;
    },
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
    (initial?.choices.length ? initial.choices : ["", "", "", ""]).map((body, key) => choiceOf(key, body, initial?.choicesHtml?.[key] ?? null, initial?.feedback?.said[key])),
  );
  const [shuffle, setShuffle] = useState(initial?.shuffleChoices ?? true);
  const [kind, setKind] = useState<QuestionKind>(() =>
    initial?.answerType === "choice" && !initial.shuffleChoices && isTrueFalse(initial.choices) ? "truefalse" : (initial?.answerType ?? firstKind ?? "choice"),
  );
  const [opened, setOpened] = useState(() => [kind].filter(keepsItsOwn));
  // How it's saved: True or false is One answer with its two choices ready made.
  // Click the picture: its picture.
  const [worth, setWorth] = useState<number | null>(null);
  const [clickPicture, setClickPicture] = useState<string | null>(() => askedPicture(initial?.spec));
  const answerType: AnswerType = kind === "truefalse" ? "choice" : kind;
  const [rightTrueFalse, setRightTrueFalse] = useState<number | null>(kind === "truefalse" && initial?.correctIndex ? initial.correctIndex - 1 : null);

  // Feedback for each answer: a question that has some opens as it was saved; a new one as the class starts them.
  const [feedback, setFeedback] = useState(initial ? initial.feedback?.on === true : feedbackDefault);
  const [saidTrueFalse, setSaidTrueFalse] = useState<string[]>(() => TRUE_FALSE.map((_, i) => (kind === "truefalse" ? (initial?.feedback?.said[i] ?? "") : "")));

  async function chooseType(next: QuestionKind) {
    if (next === kind) return;
    const filled = choices.filter((c) => c.body.trim()).length;
    // Choices aren't thrown away until saving; still, say so first.
    const keeps = (k: QuestionKind) => k === "choice" || k === "choices";
    if (keeps(kind) && !keeps(next) && filled > 0
        && !(await askConfirm({ message: `Switch to ${KIND_LABEL[next]}? Saving removes the ${filled} ${filled === 1 ? "choice" : "choices"}.`, action: "Switch" }))) return;
    // One answer <-> All that apply keeps what is marked right: the one right
    // choice becomes the first ticked box, and the first ticked box becomes the one.
    if (next === "choices" && kind === "choice" && correct !== null && rightKeys.size === 0) {
      const key = choices[correct]?.key;
      if (key !== undefined) setRightKeys(new Set([key]));
    }
    if (next === "choice" && kind === "choices") {
      const first = choices.findIndex((c) => rightKeys.has(c.key));
      setCorrect(first < 0 ? null : first);
    }
    setKind(next);
    if (keepsItsOwn(next)) setOpened((all) => (all.includes(next) ? all : [...all, next]));
  }
  // Index into `choices`. A new question starts with A marked correct: choices
  // are shuffled for students by default, so A is as good a place as any.
  const [correct, setCorrect] = useState<number | null>(
    initial ? (initial.correctIndex != null ? initial.correctIndex - 1 : null) : test ? null : 0,
  );
  // All that apply: the right choices, by key (so removing a choice keeps the others).
  const [rightKeys, setRightKeys] = useState<Set<number>>(() => new Set((initial?.correctSet ?? []).map((p) => p - 1)));
  const rightPositions = choices.flatMap((c, i) => (rightKeys.has(c.key) ? [i + 1] : []));
  const multi = answerType === "choices";

  function updateChoice(index: number, html: string) {
    setChoices((all) => all.map((c, i) => (i === index ? { ...c, html, body: choicePlainFromRich(html) } : c)));
  }

  const setSaid = (index: number, said: string) => setChoices((all) => all.map((c, i) => (i === index ? { ...c, said } : c)));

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
    ...(kind === "choice" || kind === "choices" ? choices.flatMap((c) => (c.picture ? [c.picture] : [])) : []),
    ...pictureIds(explanation),
    ...(kind === "click" && clickPicture ? [clickPicture] : []),
  ];
  const uploading = pictures.busy(inUse);
  const pictureFailed = pictures.failed(inUse);
  const waiting = pending || uploading || pictureFailed;

  // "See as a student": the question as it's written now.
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState<ReturnType<typeof draftQuestion> | null>(null);
  const seeAsStudent = () =>
    setDraft(
      draftQuestion({
        type: answerType,
        prompt,
        promptHtml,
        choices: kind === "truefalse" ? TRUE_FALSE.map((body) => ({ body, html: "" })) : choices.map((c) => ({ body: choiceText(c), html: choiceHtml(c) })),
        blanks: blankKeys.map((k) => blankSpecs[k] ?? newBlank()),
        form: new FormData(form.current!),
        pictures: pictures.pictures,
      }),
    );

  // Leaving another way: the back link, the menu, Back. (Cancel in an assessment asks for itself.)
  const [written, setWritten] = useState(false);
  const askToLeave = useCallback(async () => {
    const go = await askConfirm({
      message: questionId ? "Leave without saving? What you changed in this question is lost." : "Leave without adding this question? What you wrote is lost.",
      action: "Leave",
      stay: "Keep writing",
    });
    // Lost, as it said: coming back to this page starts over.
    if (go) onLeave();
    return go;
  }, [questionId, onLeave]);
  useLeaving(written && !pending && !test, askToLeave);

  /** Cancel, asking first when there's something written. */
  async function leave() {
    const started = prompt.trim() !== "" || choices.some((c) => c.body.trim());
    if (started && !(await askConfirm({ message: "Leave without adding this question? What you wrote is lost.", action: "Leave", stay: "Keep writing" }))) return;
    test?.onCancel();
  }

  return (
    <>
    {draft !== null && <DraftAsStudent question={draft} onClose={() => setDraft(null)} />}
    <form ref={form} action={action} onSubmit={onSubmit} onInput={() => setWritten(true)} className="space-y-6" data-testid={test ? "write-question" : undefined}>
      <input type="hidden" name="back" value={backParam(back) ?? ""} />
      <input type="hidden" name="pictures" value={JSON.stringify(pictures.saved(inUse))} />
      {picturesFailed && (
        <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          The question was saved, but its pictures weren&rsquo;t. Check them below and save again.
        </p>
      )}
      <input type="hidden" name="objectiveId" value={targetObjective} />
      <input type="hidden" name="course" value={courseId} />
      <input type="hidden" name="correct" value={(() => {
        const right = kind === "truefalse" ? rightTrueFalse : correct;
        return right === null ? "" : right + 1;
      })()} />
      <input type="hidden" name="answerType" value={answerType} />
      <input type="hidden" name="shuffle" value={shuffle && kind !== "truefalse" ? "on" : "off"} />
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

      {!test && passages.length > 0 &&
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

      <div className="flex flex-wrap items-end justify-between gap-3">
        <KindField kind={kind} onChange={chooseType} startOpen={choose} practice={back?.kind === "practice"} />
        <button type="button" onClick={seeAsStudent} className={secondaryButtonClass}>
          See as a student
        </button>
      </div>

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
      ) : keepsItsOwn(kind) ? null : kind === "truefalse" ? (
        <fieldset data-testid="true-false">
          <legend className="text-sm font-medium text-slate-700">Select the correct answer</legend>
          <div className="mt-3 space-y-2">
            {TRUE_FALSE.map((word, i) => (
              <div key={word} className="space-y-2">
              <label className="flex min-h-11 items-center gap-3 text-slate-900">
                <input type="hidden" name="choice" value={word} />
                <input type="hidden" name="choice_html" value={`<p>${word}</p>`} />
                <input
                  type="radio"
                  name={`${id}-right`}
                  form={NO_FORM}
                  checked={rightTrueFalse === i}
                  onChange={() => setRightTrueFalse(i)}
                  className="size-4 shrink-0 [--check:var(--color-accent-600)]"
                />
                {word}
              </label>
              <FeedbackField choice={word} value={saidTrueFalse[i]} on={feedback} onChange={(said) => setSaidTrueFalse((all) => all.map((x, n) => (n === i ? said : x)))} />
              </div>
            ))}
          </div>
          <div className="mt-4">
            <FeedbackSwitch on={feedback} onChange={setFeedback} written={saidTrueFalse.some((x) => x.trim())} />
          </div>
        </fieldset>
      ) : (
      <fieldset>
        <legend className="text-sm font-medium text-slate-700">Answer choices</legend>
        <p className="mt-0.5 text-sm text-slate-500">
          {multi ? "Tick every right answer (at least one). Students see \u201cSelect all that apply.\u201d" : "Select the correct answer."}{" "}
          {shuffle
            ? "Students see the choices in a random order."
            : "Students see the choices in this order."}
        </p>
        <ol className={`mt-3 ${feedback ? "space-y-4" : "space-y-2"}`}>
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
                  name={`${id}-correct`}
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
              <FeedbackField choice={letters[index]} value={choice.said} on={feedback} onChange={(said) => setSaid(index, said)} />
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
              setChoices((all) => [...all, { key, body: "", picture: null, html: "", said: "" }]);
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
        <div className="mt-4">
          <FeedbackSwitch on={feedback} onChange={setFeedback} written={choices.some((c) => c.said.trim())} />
        </div>
        <label className="mt-4 flex items-start gap-3 text-sm text-slate-700">
          <input
            type="checkbox"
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

      {/* These hold what's typed themselves. A type left for another stays here, hidden and out of the form, so changing back finds it. */}
      {opened.map((k) => (
        <fieldset key={k} hidden={k !== kind} disabled={k !== kind} className="min-w-0">
          {k === "number" ? (
            <NumberAnswerFields initial={initial?.number ?? null} />
          ) : isGraded(k) ? (
            <GradedAnswerFields onWorth={setWorth} courseId={courseId} type={k} initial={initial?.answerType === k ? (initial.spec as GradedSpec | null | undefined) ?? null : null} />
          ) : (
            <PlacedAnswerFields type={k} initial={initial?.answerType === k ? (initial.spec as PlacedSpec | null) : null} partPoints={initial?.partPoints ?? true} pictures={pictures} onPicture={setClickPicture} />
          )}
        </fieldset>
      ))}

      {/* Students never see it on a question you grade. What's written is kept. */}
      <div hidden={isGraded(kind)}>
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
        <p className="mt-0.5 text-sm text-slate-500">In practice, students see it right after they answer. In a quiz or test, once you show the answers.</p>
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

      {test && <TestPlace test={test} worth={isGraded(kind) ? worth : null} />}

      <div className="flex flex-wrap items-center gap-3">
        {test || (back?.kind === "practice" && questionId === null) ? (
          <>
            <button type="submit" name="intent" value="activate" disabled={waiting} aria-busy={pending} className={primaryButtonClass}>
              {pending ? "Saving…" : `Add to ${test ? test.word : "practice"}`}
            </button>
            <button type="submit" name="intent" value="again" disabled={waiting} aria-busy={pending} className={secondaryButtonClass}>
              Add and write another
            </button>
            {!test && (
              <button type="submit" name="intent" value="draft" disabled={waiting} aria-busy={pending} className={secondaryButtonClass}>
                Save as draft
              </button>
            )}
          </>
        ) : status === null || status === "draft" ? (
          <>
            <button type="submit" name="intent" value="activate" disabled={waiting} aria-busy={pending} className={primaryButtonClass}>
              {pending ? "Saving…" : "Save and activate"}
            </button>
            <button type="submit" name="intent" value="draft" disabled={waiting} aria-busy={pending} className={secondaryButtonClass}>
              Save as draft
            </button>
          </>
        ) : (
          <button type="submit" name="intent" value="draft" disabled={waiting} aria-busy={pending} className={primaryButtonClass}>
            {pending ? "Saving…" : "Save changes"}
          </button>
        )}
        {test ? (
          <button type="button" onClick={leave} className="btn btn-plain">
            Cancel
          </button>
        ) : (
          <Link href={back ? questionBackPath(courseId, back) : skillPath(courseId, objectiveId)} className="btn btn-plain">
            Cancel
          </Link>
        )}
      </div>
    </form>
    </>
  );
}

/** Under a question written for an assessment: its points there, and whether it's also kept in a skill. */
function TestPlace({ test, worth }: { test: EditorTest; /** From its rubric, until the points are typed. */ worth: number | null }) {
  const id = useId();
  const [place, setPlace] = useState("test");
  // Kept here, and the menus out of the form (NO_FORM): a save that fails resets the form's own fields.
  const [typed, setPoints] = useState<string | null>(null);
  const points = typed ?? (worth === null ? "1" : String(Math.min(100, worth)));
  const [skill, setSkill] = useState({ name: "", unit: "" });
  const saveTo = place === "test" || place === "new" ? place : "existing";
  return (
    <div className="space-y-3 border-t border-slate-200 pt-5">
      <input type="hidden" name="saveTo" value={saveTo} />
      {saveTo === "existing" && <input type="hidden" name="skillId" value={place} />}
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor={`${id}-points`} className="block text-sm font-medium text-slate-700">
            Points
          </label>
          <input id={`${id}-points`} name="points" type="number" min={0.01} max={100} step="any" value={points} onChange={(e) => setPoints(e.target.value)} className={`${inputClass} w-24`} />
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-place`} className="block text-sm font-medium text-slate-700">
            Keep it in
          </label>
          <select id={`${id}-place`} form={NO_FORM} value={place} onChange={(e) => setPlace(e.target.value)} className={inputClass}>
            <option value="test">Only this {test.word}</option>
            {test.skills.length > 0 && (
              <optgroup label="A skill">
                {test.skills.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </optgroup>
            )}
            <option value="new">A new skill…</option>
          </select>
        </div>
      </div>
      {saveTo === "new" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-skill-name`} className="block text-sm font-medium text-slate-700">
              Skill name
            </label>
            <input id={`${id}-skill-name`} name="skillName" value={skill.name} onChange={(e) => setSkill({ ...skill, name: e.target.value })} required maxLength={200} className={inputClass} />
          </div>
          <div>
            <label htmlFor={`${id}-skill-unit`} className="block text-sm font-medium text-slate-700">
              Unit
            </label>
            <input type="hidden" name="skillUnit" value={skill.unit} />
            <select id={`${id}-skill-unit`} form={NO_FORM} value={skill.unit} onChange={(e) => setSkill({ ...skill, unit: e.target.value })} className={inputClass}>
              <option value="">No unit</option>
              {test.units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.title}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      {saveTo !== "test" && (
        <p className="text-sm text-slate-600">
          It stays out of practice until this {test.word} has closed in every period. You can release it sooner from the skill&rsquo;s page.
        </p>
      )}
    </div>
  );
}
