"use client";

import { useClassRole } from "@/app/ui/class-role";
import { confirmSubmit } from "@/app/ui/confirm";
import { useId, useState } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { BrowserOnly, ErrorText } from "@/app/ui/assignment-forms";
import { inputClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { isoToLocalInput, localInputToIso } from "@/app/ui/local-time";
import { PaperScoreForm } from "@/app/ui/paper-score-form";
import { allowAnotherAttempt, overrideTestScore, setTestStudentTime } from "@/lib/test-actions";
import { TEST_TIME_CHOICES } from "@/lib/test-rules";

// A teacher's controls on one student and one test (docs/redesign-phase-8-plan.md,
// 8c): extra time on this test, another attempt (optionally in their own
// window), a score override with a note, and which attempt counts. The
// database checks and audits each one.

/** On a results row: extra time on this test, and another attempt. */
export function StudentTestManage({
  courseId,
  periodTestId,
  studentId,
  name,
  kindWord,
  multiplier,
  canRetake,
  inProgress,
  pastClose,
  answersSeen,
}: {
  courseId: string;
  periodTestId: string;
  studentId: string;
  name: string;
  kindWord: string;
  /** This test's extra time for them; null: their usual. */
  multiplier: number | null;
  /** They've submitted, and fewer than 10 attempts. */
  canRetake: boolean;
  inProgress: boolean;
  /** Closed for them: another attempt needs its own window. */
  pastClose: boolean;
  /** Their result has shown them the right answers. */
  answersSeen: boolean;
}) {
  const { canEdit } = useClassRole();
  return (
    <details className="text-left" data-testid="student-manage">
      <summary className="cursor-pointer text-xs font-medium whitespace-nowrap text-brand-700 hover:text-brand-900">Manage</summary>
      <BrowserOnly>
        <div className="mt-3 w-72 space-y-5 rounded-lg border border-slate-200 bg-white p-4">
          <ExtraTimeForm courseId={courseId} periodTestId={periodTestId} studentId={studentId} multiplier={multiplier} inProgress={inProgress} kindWord={kindWord} />
          {canRetake && canEdit && (
            <AnotherAttemptForm
              courseId={courseId}
              periodTestId={periodTestId}
              studentId={studentId}
              name={name}
              kindWord={kindWord}
              pastClose={pastClose}
              answersSeen={answersSeen}
            />
          )}
          {/* A printed copy's score (§11); not while they're sitting it online. */}
          {!inProgress && <PaperScoreForm courseId={courseId} periodTestId={periodTestId} studentId={studentId} name={name} />}
        </div>
      </BrowserOnly>
    </details>
  );
}

function ExtraTimeForm({
  courseId,
  periodTestId,
  studentId,
  multiplier,
  inProgress,
  kindWord,
}: {
  courseId: string;
  periodTestId: string;
  studentId: string;
  multiplier: number | null;
  inProgress: boolean;
  kindWord: string;
}) {
  const id = useId();
  const [state, action, pending] = useActionState(setTestStudentTime.bind(null, courseId, periodTestId, studentId), undefined);
  return (
    <form action={action} className="space-y-2" data-testid="student-extra-time">
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        Extra time on this {kindWord}
      </label>
      <select id={id} name="multiplier" defaultValue={multiplier === null ? "standing" : String(multiplier)} disabled={inProgress} className={inputClass}>
        {TEST_TIME_CHOICES.map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </select>
      {inProgress ? (
        <p className="text-xs text-slate-500">They&rsquo;re taking it now: use Add time in the live view.</p>
      ) : (
        <p className="text-xs text-slate-500">Used when they start. Their usual extra time is set on their page.</p>
      )}
      <ErrorText state={state} />
      {!inProgress && (
        <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
          {pending ? "Saving…" : "Save"}
        </button>
      )}
    </form>
  );
}

function AnotherAttemptForm({
  courseId,
  periodTestId,
  studentId,
  name,
  kindWord,
  pastClose,
  answersSeen,
}: {
  courseId: string;
  periodTestId: string;
  studentId: string;
  name: string;
  kindWord: string;
  pastClose: boolean;
  answersSeen: boolean;
}) {
  const [state, action, pending] = useActionState(allowAnotherAttempt.bind(null, courseId, periodTestId, studentId), undefined);
  const [ownWindow, setOwnWindow] = useState(pastClose);
  return (
    <form action={action} className="space-y-2 border-t border-slate-100 pt-4" data-testid="student-another-attempt">
      <p className="text-sm font-medium text-slate-700">Another attempt</p>
      <p className="text-xs text-slate-500">
        {name} gets a new paper (new random questions and order). Which attempt counts is set on the {kindWord}.
      </p>
      {pastClose ? (
        <p className="text-xs text-slate-600">The {kindWord} has closed for them, so give the attempt its own window.</p>
      ) : (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={ownWindow} onChange={(e) => setOwnWindow(e.target.checked)} />
          Its own window (a make-up time)
        </label>
      )}
      {ownWindow && (
        <>
          <TimeField name="opensAt" label="Opens" required />
          <TimeField name="closesAt" label="Closes" required />
          <p className="text-xs text-slate-500">Their result waits until this window closes; everyone else&rsquo;s doesn&rsquo;t.</p>
        </>
      )}
      <ErrorText state={state} />
      <button
        type="submit"
        disabled={pending} aria-busy={pending}
        className={secondaryButtonClass}
        data-testid="allow-another-attempt"
        // Still allowed: the teacher decides (builder-2 review).
        onClick={answersSeen ? confirmSubmit({ message: `${name} has already seen the right answers for this assessment.`, action: "Allow another attempt" }) : undefined}
      >
        {pending ? "Saving…" : "Allow another attempt"}
      </button>
    </form>
  );
}

/** On a submitted paper: the teacher's score with a note, or back to the graded one. */
export function ScoreOverrideForm({
  courseId,
  attemptId,
  current,
  overridden,
}: {
  courseId: string;
  attemptId: string;
  current: number | null;
  overridden: boolean;
}) {
  const id = useId();
  const [state, action, pending] = useActionState(overrideTestScore.bind(null, courseId, attemptId), undefined);
  const [computed, setComputed] = useState(false);
  return (
    <form action={action} className="space-y-3 px-5 py-4" data-testid="score-override">
      <input type="hidden" name="computed" value={computed ? "1" : "0"} />
      {!computed && (
        <div>
          <label htmlFor={`${id}-pct`} className="block text-sm font-medium text-slate-700">
            Score (%)
          </label>
          <input
            id={`${id}-pct`}
            name="percent"
            type="number"
            min={0}
            max={100}
            step={0.01}
            required
            defaultValue={current ?? undefined}
            className={`${inputClass} w-28`}
          />
        </div>
      )}
      <div>
        <label htmlFor={`${id}-note`} className="block text-sm font-medium text-slate-700">
          Why
        </label>
        <textarea id={`${id}-note`} name="note" required maxLength={500} rows={2} className={inputClass} placeholder="Question 4 had two right answers" />
      </div>
      {overridden && (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={computed} onChange={(e) => setComputed(e.target.checked)} />
          Use the graded score again
        </label>
      )}
      <ErrorText state={state} />
      <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
        {pending ? "Saving…" : computed ? "Use the graded score" : "Set score"}
      </button>
    </form>
  );
}

/**
 * A datetime-local field submitting an ISO time under `name`. Left as it was,
 * it submits the stored time exactly (the field shows minutes only, and the
 * database compares times exactly once a test has opened).
 */
function TimeField({
  name,
  label,
  initial = null,
  required = false,
  disabled = false,
}: {
  name: string;
  label: string;
  initial?: string | null;
  required?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const start = isoToLocalInput(initial);
  const [local, setLocal] = useState(start);
  const value = initial && local === start ? initial : localInputToIso(local);
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      <input
        id={id}
        type="datetime-local"
        required={required}
        disabled={disabled}
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        className={`${inputClass} max-w-xs disabled:bg-slate-50`}
      />
      <input type="hidden" name={name} value={value} />
    </div>
  );
}
