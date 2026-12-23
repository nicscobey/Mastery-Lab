"use client";

import { askConfirm } from "@/app/ui/confirm";
import { useRouter } from "next/navigation";
import { useCallback, useId, useRef, useState, useTransition } from "react";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { NumberAnswerFields } from "@/app/ui/number-answer-fields";
import { holdFor, useOpenWork, type FieldSpec } from "@/app/ui/open-work";
import { useAutosave } from "@/app/ui/save-status";
import { useToast } from "@/app/ui/toast";
import type { VideoSkill } from "@/lib/video-data";
import {
  addVideoQuestion,
  addVideoQuestionsFromBank,
  moveVideoQuestion,
  removeVideoQuestion,
  saveVideoQuestionToBank,
  updateVideoQuestion,
  type QuestionFields,
} from "@/lib/video-question-actions";
import { numberKeySummary, type NumberSpec } from "@/lib/number-answer";
import {
  byTime,
  choiceHtmlWithPicture,
  choiceWithPicture,
  clampAt,
  defaultRewatchFrom,
  draftPictureIds,
  isScored,
  pointsLabel,
  questionProblem,
  type QuestionKind,
  type TeacherQuestion,
} from "@/lib/video-questions";
import { formatTime, parseTime } from "@/lib/videos";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { PictureCard } from "@/app/ui/picture-text-field";
import { QuestionRichField } from "@/app/ui/question-rich-field";
import { usePictureUploads } from "@/app/ui/use-picture-uploads";
import { plainText } from "@/lib/question-pictures";
import { choicePlainFromRich, plainFromRich, richFromPlain } from "@/lib/question-rich";
import { MAX_CHOICES } from "@/lib/choice-letters";

// "Video & questions" (docs/unit-videos-design.md, Teacher 2): the questions
// on the timeline. Markers sit on the timeline: click one to edit it, drag
// it, or move it with the arrow keys (1 s at a time). "+ Add question at
// 4:05" uses the player's current time; "Pick from question bank" adds
// copies of bank questions there.


/** One question's place in the video, on work students can open. */
const timeSpec = (q: TeacherQuestion, index: number): FieldSpec<number> => ({
  key: `time.${q.id}`,
  op: "question_time",
  saved: q.at,
  send: (at) => ({ id: q.id, at }),
  read: (sent) => (sent as { at: number }).at,
  lines: (was, now) => [{ id: q.id, label: `Question ${index + 1}`, was: `At ${formatTime(was)}`, now: `At ${formatTime(now)}` }],
});

export function QuestionTimeline({
  courseId,
  questions,
  range,
  current,
  selectedId,
  onSelect,
  disabled,
}: {
  courseId: string;
  questions: TeacherQuestion[];
  range: { start: number; end: number | null };
  current: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  disabled: boolean;
}) {
  const router = useRouter();
  const bar = useRef<HTMLDivElement>(null);
  // Times moved here but not saved yet (dragging, or arrows before the pause).
  // They save together through the page's autosave, so the header pill says
  // "Saving…" / "✓ Saved" (or the error) like every other change.
  // Each move remembers the saved time it started from: once the server's
  // time changes (saved and refreshed, or edited), the move steps aside.
  // On a video students can open, a move waits for Save changes instead.
  const work = useOpenWork();
  const [moved, setMoved] = useState<Record<string, { at: number; base: number }>>(() =>
    Object.fromEntries(questions.map((q, i) => [q.id, { at: holdFor(work, timeSpec(q, i)).start, base: q.at }])),
  );
  const pending = useRef<Record<string, number>>({});
  const mover = useAutosave(
    async (moves: Record<string, number>) => {
      for (const [id, at] of Object.entries(moves)) {
        const r = await moveVideoQuestion(courseId, id, at);
        if (r.error) return r;
      }
      pending.current = Object.fromEntries(Object.entries(pending.current).filter(([id, at]) => moves[id] !== at));
      router.refresh();
      return { ok: true };
    },
    { delay: 700 },
  );
  const save = (id: string, at: number, wait: number) => {
    const i = byTime(questions).findIndex((q) => q.id === id);
    if (i >= 0 && holdFor(work, timeSpec(byTime(questions)[i], i)).put(at)) return;
    pending.current = { ...pending.current, [id]: at };
    if (wait === 0) mover.saveNow({ ...pending.current });
    else mover.schedule({ ...pending.current });
  };
  const span = range.end !== null ? Math.max(1, range.end - range.start) : null;
  const pct = (s: number) => (span ? Math.min(100, Math.max(0, ((s - range.start) / span) * 100)) : 0);
  const timeAt = (clientX: number) => {
    const box = bar.current?.getBoundingClientRect();
    if (!box || !span) return range.start;
    return clampAt(range.start + ((clientX - box.left) / box.width) * span, range);
  };

  if (span === null) {
    return <p className="text-xs text-slate-500">Play the video once to see the timeline (STEMwise learns its length from the player).</p>;
  }
  return (
    <div className="space-y-1">
      <div ref={bar} className="relative h-8 rounded-lg bg-slate-100" data-testid="question-timeline">
        <div className="absolute inset-y-0 w-0.5 bg-brand-600" style={{ left: `${pct(current)}%` }} aria-hidden />
        {byTime(questions).map((q, i) => {
          const m = moved[q.id];
          const at = m && m.base === q.at ? m.at : q.at;
          return (
            <button
              key={q.id}
              type="button"
              disabled={disabled}
              aria-label={`Question ${i + 1} at ${formatTime(at)}${q.kind === "reflection" ? ", written" : q.graded ? "" : ", not graded"}. Arrow keys move it 1 second.`}
              aria-pressed={selectedId === q.id}
              onClick={() => onSelect(q.id)}
              onKeyDown={(e) => {
                if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                e.preventDefault();
                const next = clampAt(at + (e.key === "ArrowLeft" ? -1 : 1), range);
                setMoved((x) => ({ ...x, [q.id]: { at: next, base: q.at } }));
                save(q.id, next, 700);
              }}
              onPointerDown={(e) => {
                if (disabled) return;
                (e.target as HTMLElement).setPointerCapture(e.pointerId);
                onSelect(q.id);
              }}
              onPointerMove={(e) => {
                if (!(e.target as HTMLElement).hasPointerCapture(e.pointerId)) return;
                setMoved((x) => ({ ...x, [q.id]: { at: timeAt(e.clientX), base: q.at } }));
              }}
              onPointerUp={(e) => {
                const el = e.target as HTMLElement;
                if (!el.hasPointerCapture(e.pointerId)) return;
                el.releasePointerCapture(e.pointerId);
                if (at !== q.at || work?.edits.some((x) => x.key === `time.${q.id}`)) save(q.id, at, 0);
              }}
              className={`absolute top-1/2 flex size-7 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center rounded-full border-2 text-xs font-semibold ${
                selectedId === q.id ? "border-brand-700 bg-brand-600 text-white" : "border-white bg-amber-500 text-white hover:bg-amber-600"
              }`}
              style={{ left: `${pct(at)}%` }}
              data-testid="question-marker"
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <div className="flex justify-between text-xs text-slate-500" aria-hidden>
        <span>{formatTime(range.start)}</span>
        <span>{formatTime(range.end ?? 0)}</span>
      </div>
      {mover.error && (
        <p role="alert" className="text-sm text-red-700" data-testid="question-move-error">
          {mover.error}
        </p>
      )}
    </div>
  );
}

/** The list under the timeline: each question, its time and points. */
export function QuestionList({
  questions,
  selectedId,
  onSelect,
}: {
  questions: TeacherQuestion[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  if (questions.length === 0) return null;
  return (
    <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white" data-testid="question-list">
      {byTime(questions).map((q, i) => (
        <li key={q.id}>
          <button
            type="button"
            onClick={() => onSelect(q.id)}
            aria-current={selectedId === q.id ? "true" : undefined}
            className={`flex w-full items-start gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50 ${selectedId === q.id ? "bg-brand-50" : ""}`}
          >
            <span className="w-12 shrink-0 font-medium text-slate-900 tabular-nums">{formatTime(q.at)}</span>
            <span className="min-w-0 flex-1 truncate text-slate-800">
              {i + 1}. {plainText(q.prompt)}
            </span>
            <span className="shrink-0 text-xs text-slate-500">
              {q.pending && <span className="mr-2 font-medium text-amber-800">Not applied yet</span>}
              {q.kind === "number" && "Number · "}
              {q.kind === "reflection" ? "Written · not graded" : q.graded ? pointsLabel(q.points) : "Not graded"}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** "a new right answer and 2 points". */
function pendingWords(q: TeacherQuestion): string {
  const p = q.pending ?? {};
  const parts = [
    p.correctIndex !== undefined ? `a new right answer (${plainText(q.choices[p.correctIndex]?.body ?? `choice ${p.correctIndex + 1}`)})` : null,
    p.points !== undefined ? pointsLabel(p.points) : null,
    p.graded !== undefined ? (p.graded ? "counts toward the grade" : "doesn't count toward the grade") : null,
  ].filter(Boolean);
  return parts.join(", ");
}

/** prompt, choices and feedback are the editor's rich text (R1b); the plain versions are worked out from them. */
type Draft = {
  kind: QuestionKind;
  at: string;
  prompt: string;
  /** Each choice's words (rich text, without its picture). */
  choices: string[];
  /** Each choice's picture (shown above its words), by id; null: none. */
  choicePictures: (string | null)[];
  /** One per choice, so a choice's editor stays with it when one above is removed. */
  choiceKeys: number[];
  correctIndex: number | null;
  /** A number question's key (null until it's complete), and whether it changed here. */
  number: NumberSpec | null;
  numberChanged: boolean;
  points: string;
  graded: boolean;
  objectiveId: string;
  rewatchFrom: string;
  feedback: string;
};

const draftOf = (q: TeacherQuestion): Draft => ({
  kind: q.kind,
  at: formatTime(q.at),
  prompt: q.promptHtml || richFromPlain(q.prompt),
  choices: q.choices.map((c) => choiceWithPicture(c.body, c.body_html).html),
  choicePictures: q.choices.map((c) => choiceWithPicture(c.body, c.body_html).picture),
  choiceKeys: q.choices.map((_, i) => i),
  // Changes waiting to be applied show as the question will be.
  correctIndex: q.pending?.correctIndex ?? q.correctIndex,
  number: q.number,
  numberChanged: false,
  points: String(q.pending?.points ?? q.points),
  graded: q.pending?.graded ?? q.graded,
  objectiveId: q.objectiveId ?? "",
  rewatchFrom: q.rewatchFrom === null ? "" : formatTime(q.rewatchFrom),
  feedback: q.feedbackHtml || richFromPlain(q.feedback),
});

/**
 * The side panel for one question (new, or the one selected): the
 * question, its choices and right answer, points, graded or not, skill,
 * the part to rewatch, feedback, "Save to question bank", "Remove question".
 */
export function QuestionEditor({
  courseId,
  videoId,
  question,
  newAt,
  all,
  skills,
  range,
  onDone,
  onSaved,
  justAdded = false,
  teacherId,
}: {
  courseId: string;
  videoId: string;
  /** The teacher's own folder for new pictures. */
  teacherId: string;
  /** null: a new question at `newAt`. */
  question: TeacherQuestion | null;
  newAt: number;
  all: TeacherQuestion[];
  skills: VideoSkill[];
  range: { start: number; end: number | null };
  onDone: () => void;
  onSaved: (id: string) => void;
  /** Opened right after "Add question": it says "✓ Saved" from the start. */
  justAdded?: boolean;
}) {
  const id = useId();
  const router = useRouter();
  const toast = useToast();
  const [d, setD] = useState<Draft>(() =>
    question
      ? draftOf(question)
      : {
          kind: "choice",
          at: formatTime(newAt),
          prompt: "",
          choices: ["", "", "", ""],
          choicePictures: [null, null, null, null],
          choiceKeys: [0, 1, 2, 3],
          correctIndex: null,
          number: null,
          numberChanged: false,
          points: "1",
          graded: true,
          objectiveId: "",
          rewatchFrom: "",
          feedback: "",
        },
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(justAdded);
  const [pending, start] = useTransition();
  const locked = (question?.answered ?? 0) > 0;
  // Pictures (as in the question bank's editor): uploaded at once into the
  // teacher's folder; the question points at them when it's saved.
  const pictures = usePictureUploads(question?.pictures ?? [], teacherId);
  const choicePictureInput = useRef<HTMLInputElement>(null);
  const choiceForPicture = useRef<number | null>(null);
  const inUse = draftPictureIds(d);
  const uploading = pictures.busy(inUse);
  const pictureFailed = pictures.failed(inUse);
  const setChoicePicture = (index: number, picture: string | null) => {
    const old = d.choicePictures[index];
    if (old && old !== picture) pictures.forget(old);
    setD((x) => ({ ...x, choicePictures: x.choicePictures.map((p, j) => (j === index ? picture : p)) }));
    setSaved(false);
  };
  const set = (patch: Partial<Draft>) => {
    setD((x) => ({ ...x, ...patch }));
    setSaved(false);
  };
  // A marker dragged on the timeline moves the saved time: follow it here
  // without wiping wording the teacher hasn't saved yet.
  const [seenAt, setSeenAt] = useState(question?.at ?? null);
  if (question && question.at !== seenAt) {
    setSeenAt(question.at);
    setD((x) => ({ ...x, at: formatTime(question.at) }));
  }

  const onNumber = useCallback((number: NumberSpec | null) => {
    setD((x) => ({ ...x, number, numberChanged: true }));
    setSaved(false);
  }, []);

  const at = parseTime(d.at);
  const others = all.filter((q) => q.id !== question?.id);
  const defaultFrom = defaultRewatchFrom([...others, { id: "me", at: at ?? newAt }], "me", range.start);

  const save = () => {
    const atSec = parseTime(d.at);
    if (atSec === null) return setError("Use a time like 4:05.");
    if (atSec < range.start || (range.end !== null && atSec > range.end)) return setError("Put the question inside the part students watch.");
    if (uploading) return setError("Wait for the picture to finish uploading, then save.");
    if (pictureFailed) return setError("A picture didn't upload. Retry it or remove it, then save.");
    const points = Number(d.points);
    // A choice saves with its picture first (a choice can be a picture with no words).
    const choicesHtml = d.choices.map((c, i) => choiceHtmlWithPicture(d.choicePictures[i] ?? null, c));
    const problem = questionProblem({
      kind: d.kind,
      prompt: plainFromRich(d.prompt),
      choices: choicesHtml.map((c) => choicePlainFromRich(c)),
      correctIndex: d.correctIndex,
      number: d.number,
      points: isScored(d.kind) ? points : 1,
    });
    if (problem) return setError(problem);
    const from = d.rewatchFrom.trim() === "" ? null : parseTime(d.rewatchFrom);
    if (d.rewatchFrom.trim() !== "" && from === null) return setError("Use a time like 3:10 for the rewatch.");
    if (from !== null && from > atSec) return setError("The rewatch has to start before the question.");
    setError(null);
    const fields: QuestionFields = {
      prompt: plainFromRich(d.prompt).trim(),
      promptHtml: d.prompt,
      objectiveId: d.objectiveId || null,
      rewatchFrom: from,
      feedback: plainFromRich(d.feedback).trim(),
      feedbackHtml: d.feedback,
      pictures: pictures.saved(inUse),
    };
    if (d.kind === "choice") {
      fields.choices = choicesHtml.map((c) => choicePlainFromRich(c));
      fields.choicesHtml = choicesHtml;
      fields.correctIndex = d.correctIndex!;
      fields.points = points;
      fields.graded = d.graded;
    }
    if (d.kind === "number") {
      if (!question || d.numberChanged) fields.number = d.number!;
      fields.points = points;
      fields.graded = d.graded;
    }
    start(async () => {
      if (!question) {
        const r = await addVideoQuestion(courseId, videoId, d.kind, atSec, fields);
        if (r.error) return setError(r.error);
        toast({ message: r.message ?? "Question added" });
        router.refresh();
        if (r.id) onSaved(r.id);
        return;
      }
      if (atSec !== question.at) {
        const m = await moveVideoQuestion(courseId, question.id, atSec);
        if (m.error) return setError(m.error);
      }
      // Once answered, the right answer, points and "counts toward the
      // grade" wait as "not applied yet" (the bar at the top of the page).
      const r = await updateVideoQuestion(courseId, question.id, fields);
      if (r.error) return setError(r.error);
      setSaved(true);
      router.refresh();
    });
  };

  return (
    <section aria-labelledby={`${id}-h`} className="space-y-4 panel p-5" data-testid="question-editor">
      <div className="panel-title flex items-center justify-between gap-2">
        <h2 id={`${id}-h`}>
          {question ? `Question at ${formatTime(question.at)}` : "New question"}
        </h2>
        <button type="button" className="btn btn-plain" onClick={onDone}>
          Close
        </button>
      </div>
      {locked && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="question-answered-note">
          {question!.answered} {question!.answered === 1 ? "student has" : "students have"} answered this. Wording and time change at once and never change
          a score.{" "}
          {question!.kind === "number"
            ? "New points or “counts toward the grade” wait until you apply them at the top of the page."
            : "A new right answer, points or “counts toward the grade” waits until you apply it at the top of the page."}
        </p>
      )}
      {question?.pending && (
        <p className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs font-medium text-amber-900" data-testid="question-pending">
          Not applied yet: {pendingWords(question)}.
        </p>
      )}
      {!question && (
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Kind of question</legend>
          <div className="mt-1 flex flex-wrap gap-4 text-sm">
            {(
              [
                ["choice", "Multiple choice"],
                ["number", "Number"],
                ["reflection", "Written answer (not graded)"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2">
                <input type="radio" name={`${id}-kind`} checked={d.kind === k} onChange={() => set({ kind: k })} className="size-4" />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <label className="block text-sm font-medium text-slate-700">
        Pauses at
        <input value={d.at} onChange={(e) => set({ at: e.target.value })} className={`${inputClass} w-24`} data-testid="question-at" />
      </label>
      <QuestionRichField
        name="prompt"
        label="Question"
        initialText=""
        initialHtml={d.prompt}
        onChange={(_, html) => set({ prompt: html })}
        pictures={pictures}
        where="question"
        testId="question-prompt"
      />
      {d.kind === "choice" && (
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Choices (select the right one)</legend>
          <div className="mt-1 space-y-2">
            {d.choices.map((c, i) => (
              <div key={d.choiceKeys[i]} className="space-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`${id}-right`}
                  checked={d.correctIndex === i}
                  onChange={() => set({ correctIndex: i })}
                  aria-label={`Choice ${i + 1} is the right answer`}
                  className="size-4"
                  data-testid="question-correct"
                />
                <div className="min-w-0 flex-1">
                  <FullEditor
                    label={`Choice ${i + 1}`}
                    hideLabel
                    level="short"
                    singleLine
                    compact
                    value={c}
                    placeholder={d.choicePictures[i] ? "Words with the picture (optional)" : undefined}
                    onChange={(html) => set({ choices: d.choices.map((y, j) => (j === i ? html : y)) })}
                    testId="question-choice"
                  />
                </div>
                {!d.choicePictures[i] && (
                  <button
                    type="button"
                    onClick={() => {
                      choiceForPicture.current = i;
                      choicePictureInput.current?.click();
                    }}
                    aria-label={`Add a picture to choice ${i + 1}`}
                    className="shrink-0 rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
                  >
                    Picture
                  </button>
                )}
                {!locked && d.choices.length > 2 && (
                  <button
                    type="button"
                    aria-label={`Remove choice ${i + 1}`}
                    className="rounded px-1.5 text-slate-500 hover:text-red-700"
                    onClick={() => {
                      const old = d.choicePictures[i];
                      if (old) pictures.forget(old);
                      set({
                        choices: d.choices.filter((_, j) => j !== i),
                        choicePictures: d.choicePictures.filter((_, j) => j !== i),
                        choiceKeys: d.choiceKeys.filter((_, j) => j !== i),
                        correctIndex: d.correctIndex === null ? null : d.correctIndex === i ? null : d.correctIndex > i ? d.correctIndex - 1 : d.correctIndex,
                      });
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
              {d.choicePictures[i] && (
                <div className="ml-6">
                  <PictureCard
                    n={0}
                    where={`choice ${i + 1}`}
                    picture={pictures.pictures[d.choicePictures[i]!]}
                    first
                    last
                    onAlt={(alt) => pictures.setAlt(d.choicePictures[i]!, alt)}
                    onRetry={() => pictures.retry(d.choicePictures[i]!)}
                    onReplace={() => {
                      choiceForPicture.current = i;
                      choicePictureInput.current?.click();
                    }}
                    onRemove={() => setChoicePicture(i, null)}
                  />
                </div>
              )}
              </div>
            ))}
          </div>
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
                setError("That picture can't be used. Use a PNG, JPEG, GIF or WebP file under 10 MB.");
                return;
              }
              const old = d.choicePictures[index];
              if (old) {
                const alt = pictures.pictures[old]?.alt;
                if (alt) pictures.setAlt(added, alt);
              }
              setChoicePicture(index, added);
            }}
          />
          {!locked && d.choices.length < MAX_CHOICES && (
            <button type="button" className="mt-2 text-sm font-medium text-brand-700 hover:underline" onClick={() => set({ choices: [...d.choices, ""], choicePictures: [...d.choicePictures, null], choiceKeys: [...d.choiceKeys, Math.max(-1, ...d.choiceKeys) + 1] })}>
              + Add a choice
            </button>
          )}
        </fieldset>
      )}
      {d.kind === "number" &&
        (locked ? (
          <div className="space-y-1 text-sm" data-testid="question-number-locked">
            <p className="font-medium text-slate-700">Number answer</p>
            <p className="text-slate-800">{question!.number ? numberKeySummary(question!.number) : "No right answer saved."}</p>
            <p className="text-xs text-slate-500">Students have answered, so the right answer stays. To change it, add a new question.</p>
          </div>
        ) : (
          <NumberAnswerFields initial={question?.number ?? null} onChange={onNumber} />
        ))}
      {isScored(d.kind) && (
        <div className="flex flex-wrap items-end gap-4">
          <label className="block text-sm font-medium text-slate-700">
            Points
            <input
              type="number"
              min={0.5}
              max={100}
              step={0.5}
              value={d.points}
              onChange={(e) => set({ points: e.target.value })}
              className={`${inputClass} w-24`}
              data-testid="question-points"
            />
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm text-slate-800">
            <input type="checkbox" checked={d.graded} onChange={(e) => set({ graded: e.target.checked })} className="size-4" data-testid="question-graded" />
            Counts toward the grade
          </label>
        </div>
      )}
      <label className="block text-sm font-medium text-slate-700">
        Skill <span className="font-normal text-slate-500">(optional, for your reports; never changes skill levels)</span>
        <select value={d.objectiveId} onChange={(e) => set({ objectiveId: e.target.value })} className={inputClass} data-testid="question-skill">
          <option value="">No skill</option>
          {skills.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
      </label>
      {isScored(d.kind) && (
        <>
          <label className="block text-sm font-medium text-slate-700">
            If they get it wrong: rewatch from
            <input
              value={d.rewatchFrom}
              onChange={(e) => set({ rewatchFrom: e.target.value })}
              placeholder={formatTime(defaultFrom)}
              className={`${inputClass} w-24`}
              data-testid="question-rewatch"
            />
            <span className="mt-1 block text-xs font-normal text-slate-500">
              to {d.at || "the question"}. Empty: from {defaultFrom === range.start ? "the start" : "the question before"} ({formatTime(defaultFrom)}).
            </span>
          </label>
          <QuestionRichField
            name="feedback"
            label="Feedback after a wrong answer (optional)"
            initialText=""
            initialHtml={d.feedback}
            onChange={(_, html) => set({ feedback: html })}
            pictures={pictures}
            where="feedback"
            maxLength={20_000}
            testId="question-feedback"
          />
        </>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" data-testid="question-error">
          {error}
        </p>
      )}
      {(uploading || pictureFailed) && (
        <p className="text-sm text-slate-600" data-testid="picture-save-state" aria-live="polite">
          {uploading ? "Not saved yet: a picture is still uploading…" : "Not saved yet: a picture didn't upload. Retry it or remove it."}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={primaryButtonClass} disabled={pending || uploading || pictureFailed} aria-busy={pending} onClick={save} data-testid="question-save">
          {pending ? "Saving…" : question ? "Save question" : "Add question"}
        </button>
        {saved && (
          <span role="status" className="text-sm font-medium text-emerald-700">
            ✓ Saved
          </span>
        )}
      </div>
      {question && <QuestionExtras courseId={courseId} question={question} skillId={d.objectiveId || null} onRemoved={onDone} />}
    </section>
  );
}

/** "Save to question bank" and "Remove question". */
function QuestionExtras({ courseId, question, skillId, onRemoved }: { courseId: string; question: TeacherQuestion; skillId: string | null; onRemoved: () => void }) {
  const work = useOpenWork();
  const router = useRouter();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2 border-t border-slate-100 pt-3">
      <div className="flex flex-wrap gap-2">
        {isScored(question.kind) &&
          (question.bankQuestionId ? (
            <span className="text-sm text-slate-600">✓ In the question bank</span>
          ) : (
            <button
              type="button"
              className={secondaryButtonClass}
              disabled={pending} aria-busy={pending}
              onClick={() => {
                if (!skillId) return setError("Choose a skill above (and save), so the question bank knows where it goes.");
                start(async () => {
                  const r = await saveVideoQuestionToBank(courseId, question.id, skillId);
                  if (r.error) setError(r.error);
                  else {
                    setError(null);
                    toast({ message: r.message ?? "Saved to the question bank" });
                    router.refresh();
                  }
                });
              }}
              data-testid="question-to-bank"
            >
              Save to question bank
            </button>
          ))}
        <button
          type="button"
          className="rounded-lg px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:text-slate-500"
          disabled={pending} aria-busy={pending}
          onClick={async () => {
            if (question.answered > 0) return setError("Students have answered this question, so it can't be removed yet.");
            if (!(await askConfirm({ message: "Remove this question?", action: "Remove question" }))) return;
            start(async () => {
              const r = await removeVideoQuestion(courseId, question.id);
              if (r.error) setError(r.error);
              else {
                toast({ message: r.message ?? "Question removed" });
                work?.put(`time.${question.id}`, null);
                onRemoved();
                router.refresh();
              }
            });
          }}
          data-testid="question-remove"
        >
          Remove question
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/** "Pick from question bank": a skill, its questions, tick some, add them at the current time. */
export function PickFromBank({
  courseId,
  videoId,
  skills,
  at,
  onDone,
}: {
  courseId: string;
  videoId: string;
  skills: VideoSkill[];
  at: number;
  onDone: () => void;
}) {
  const id = useId();
  const router = useRouter();
  const toast = useToast();
  const [skillId, setSkillId] = useState(skills.find((s) => s.questions.length > 0)?.id ?? "");
  const [ticked, setTicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const skill = skills.find((s) => s.id === skillId);
  return (
    <section aria-labelledby={`${id}-h`} className="space-y-3 panel p-5" data-testid="pick-from-bank">
      <div className="panel-title flex items-center justify-between gap-2">
        <h2 id={`${id}-h`}>
          From the question bank, at {formatTime(at)}
        </h2>
        <button type="button" className="btn btn-plain" onClick={onDone}>
          Close
        </button>
      </div>
      {skills.length === 0 ? (
        <p className="text-sm text-slate-600">This class has no skills yet, so its question bank is empty. Write a question instead.</p>
      ) : (
        <>
          <label className="block text-sm font-medium text-slate-700">
            Skill
            <select
              value={skillId}
              onChange={(e) => {
                setSkillId(e.target.value);
                setTicked([]);
              }}
              className={inputClass}
            >
              {skills.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.questions.length})
                </option>
              ))}
            </select>
          </label>
          {skill && skill.questions.length === 0 && <p className="text-sm text-slate-600">No questions in this skill yet.</p>}
          {skill && skill.questions.length > 0 && (
            <ul className="max-h-64 space-y-1 overflow-y-auto">
              {skill.questions.map((q) => (
                <li key={q.id}>
                  <label className="flex items-start gap-2 rounded px-2 py-1 text-sm hover:bg-slate-50">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4"
                      checked={ticked.includes(q.id)}
                      onChange={(e) => setTicked((t) => (e.target.checked ? [...t, q.id] : t.filter((x) => x !== q.id)))}
                    />
                    <span className="text-slate-800">
                      {q.prompt}
                      {q.number && <span className="ml-1 text-xs text-slate-500">(Number)</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        type="button"
        className={primaryButtonClass}
        disabled={pending || ticked.length === 0} aria-busy={pending}
        onClick={() =>
          start(async () => {
            const r = await addVideoQuestionsFromBank(courseId, videoId, ticked, Math.round(at));
            if (r.error) setError(r.error);
            else {
              toast({ message: r.message ?? "Questions added" });
              router.refresh();
              onDone();
            }
          })
        }
        data-testid="pick-add"
      >
        {ticked.length <= 1 ? `Add at ${formatTime(at)}` : `Add ${ticked.length} at ${formatTime(at)}`}
      </button>
    </section>
  );
}
