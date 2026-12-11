"use client";

import { useActionState, useId, useState } from "react";
import { BrowserOnly, ErrorText, ReferenceSheetChoices } from "@/app/ui/assignment-forms";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { isoToLocalInput, localInputToIso } from "@/app/ui/local-time";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import type { SheetId } from "@/lib/reference-sheets/registry";
import { assignTest, updateTestPeriod } from "@/lib/test-actions";
import { RELEASE_CHOICES, type ReleaseRule } from "@/lib/test-rules";

// Assigning a test to periods and changing one period's settings
// (docs/redesign-phase-8-plan.md, 8a). Each period keeps its own dates and
// settings, all editable until it opens; after that only a later close time
// and the results settings (and Graded, until someone starts).

/**
 * A datetime-local field submitting an ISO time under `name`. Left as it was,
 * it submits the stored time exactly (the field shows minutes only, and the
 * database compares times exactly once a test has opened).
 */
export function TimeField({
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

/** Closes at a set time, or when the teacher clicks "Close now". */
function CloseChoice({ initial, noCloseFirst }: { initial: string | null; noCloseFirst: boolean }) {
  const id = useId();
  const [none, setNone] = useState(noCloseFirst);
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-700">Closes</legend>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-700">
        <label className="flex items-center gap-2">
          <input type="radio" name={`${id}-closes`} checked={!none} onChange={() => setNone(false)} className="accent-brand-600" />
          At a set time
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name={`${id}-closes`} checked={none} onChange={() => setNone(true)} className="accent-brand-600" />
          When I close it
        </label>
      </div>
      {none ? (
        <>
          <input type="hidden" name="closes" value="none" />
          <input type="hidden" name="closesAt" value="" />
          <p className="mt-2 text-sm text-slate-500">
            It stays open until you click <span className="font-medium">Close now</span> on the period or in the live view.
            Until then nobody is marked Missing, and results and answers set to wait for the close keep waiting.
          </p>
        </>
      ) : (
        <>
          <div className="mt-3">
            <TimeField name="closesAt" label="Closing time" initial={initial} required />
          </div>
          <p className="mt-2 text-sm text-slate-500">
            Students can start until it closes; a late start gets only the time left. Extra time moves a student&rsquo;s
            close time too.
          </p>
        </>
      )}
    </fieldset>
  );
}

function GradedChoice({ graded, locked }: { graded: boolean; locked: boolean }) {
  const id = useId();
  const [value, setValue] = useState(graded);
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-700">Grade</legend>
      <input type="hidden" name="graded" value={value ? "graded" : "not_graded"} />
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {(
          [
            [true, "Graded", "Counts in Grades. Missing once the window closes with nothing submitted."],
            [false, "Not graded", "A practice run. Students still see their score; it doesn't count."],
          ] as const
        ).map(([v, title, text]) => (
          <label
            key={title}
            className={`flex gap-3 rounded-lg border p-3 text-sm ${value === v ? "border-brand-500 bg-brand-50" : "border-slate-200"} ${
              locked ? "cursor-not-allowed opacity-70" : "cursor-pointer"
            }`}
          >
            <input
              type="radio"
              name={`${id}-graded`}
              checked={value === v}
              disabled={locked}
              onChange={() => setValue(v)}
              className="mt-0.5 accent-brand-600"
            />
            <span>
              <span className="font-medium text-slate-900">{title}</span>
              <span className="block text-slate-600">{text}</span>
            </span>
          </label>
        ))}
      </div>
      {locked && <p className="mt-2 text-sm text-slate-500">Students have started, so this can&rsquo;t change.</p>}
    </fieldset>
  );
}

function ResultsChoice({ release, showAnswers }: { release: ReleaseRule; showAnswers: boolean }) {
  const id = useId();
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-700">When students see their results</legend>
      <div className="mt-2 space-y-1.5 text-sm text-slate-800">
        {RELEASE_CHOICES.map(([value, label]) => (
          <label key={value} className="flex items-center gap-2">
            <input type="radio" name="release" value={value} defaultChecked={release === value} className="accent-brand-600" />
            {label}
          </label>
        ))}
      </div>
      <label htmlFor={`${id}-answers`} className="mt-3 flex items-center gap-2 text-sm text-slate-800">
        <input id={`${id}-answers`} type="checkbox" name="showAnswers" defaultChecked={showAnswers} className="accent-brand-600" />
        Show answers with the results (each question, their answer and the correct one)
      </label>
    </fieldset>
  );
}

/** Assign the test to one or more periods that don't have it yet, with the same settings. */
/** `defaults`: the class's course defaults for per-period settings (Class settings › Course defaults). */
export function TestAssignForm(props: {
  courseId: string;
  testId: string;
  periods: { id: string; label: string }[];
  defaults?: { sheets: SheetId[]; release: ReleaseRule; showAnswers: boolean };
}) {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return (
    <BrowserOnly>
      <AssignFields key={generation} {...props} onSubmit={markSubmitted} />
    </BrowserOnly>
  );
}

function AssignFields({
  courseId,
  testId,
  periods,
  defaults,
  onSubmit,
}: {
  courseId: string;
  testId: string;
  periods: { id: string; label: string }[];
  defaults?: { sheets: SheetId[]; release: ReleaseRule; showAnswers: boolean };
  onSubmit: () => void;
}) {
  const id = useId();
  const [state, action, pending] = useActionState(assignTest.bind(null, courseId, testId), undefined);
  const [chosen, setChosen] = useState<string[]>(() => periods.map((p) => p.id));
  const [opensNow, setOpensNow] = useState(true);
  return (
    <form action={action} onSubmit={onSubmit} className="space-y-5" data-testid="test-assign-form">
      <fieldset>
        <legend className="text-sm font-medium text-slate-700">Periods</legend>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
          {periods.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-sm text-slate-800">
              <input
                type="checkbox"
                name="periodId"
                value={p.id}
                checked={chosen.includes(p.id)}
                onChange={(e) => setChosen((cur) => (e.target.checked ? [...cur, p.id] : cur.filter((x) => x !== p.id)))}
                className="accent-brand-600"
              />
              {p.label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="text-sm font-medium text-slate-700">Opens</legend>
        <div className="mt-2 flex flex-wrap gap-6 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" name={`${id}-opens`} checked={opensNow} onChange={() => setOpensNow(true)} className="accent-brand-600" />
            Now
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name={`${id}-opens`} checked={!opensNow} onChange={() => setOpensNow(false)} className="accent-brand-600" />
            At a later time
          </label>
        </div>
        {opensNow ? (
          <input type="hidden" name="opensAt" value="" />
        ) : (
          <div className="mt-3">
            <TimeField name="opensAt" label="Opening time" required />
          </div>
        )}
      </fieldset>
      <CloseChoice initial={null} noCloseFirst={false} />
      <GradedChoice graded locked={false} />
      <ReferenceSheetChoices during="the test" initial={defaults?.sheets ?? []} />
      <ResultsChoice release={defaults?.release ?? "after_close"} showAnswers={defaults?.showAnswers ?? false} />
      <ErrorText state={state} />
      <button type="submit" disabled={pending || chosen.length === 0} className={primaryButtonClass}>
        {pending
          ? "Assigning…"
          : chosen.length === 0
            ? "Choose a period"
            : `Assign to ${chosen.length} ${chosen.length === 1 ? "period" : "periods"}`}
      </button>
    </form>
  );
}

/** One period's settings. Before it opens: everything. After: a later close time and the results settings. */
export function TestPeriodEditForm({
  courseId,
  period,
  opened,
  started,
}: {
  courseId: string;
  period: {
    id: string;
    opensAt: string;
    closesAt: string | null;
    graded: boolean;
    sheets: SheetId[];
    release: ReleaseRule;
    showAnswers: boolean;
  };
  opened: boolean;
  /** Someone in the period has started: Graded is fixed. */
  started: boolean;
}) {
  const [state, action, pending] = useActionState(updateTestPeriod.bind(null, courseId, period.id), undefined);
  return (
    <BrowserOnly>
      <form action={action} className="space-y-5" data-testid="test-period-edit">
        {opened ? (
          <>
            <input type="hidden" name="opensAt" value={period.opensAt} />
            {period.sheets.map((s) => (
              <input key={s} type="hidden" name="referenceSheets" value={s} />
            ))}
            <p className="text-sm text-slate-500">
              The test has opened, so its opening time and reference sheets are fixed. The close time can only move
              later; each change is recorded.
            </p>
          </>
        ) : (
          <TimeField name="opensAt" label="Opens" initial={period.opensAt} required />
        )}
        <CloseChoice initial={period.closesAt} noCloseFirst={period.closesAt === null} />
        <GradedChoice graded={period.graded} locked={started} />
        {!opened && <ReferenceSheetChoices initial={period.sheets} during="the test" />}
        <ResultsChoice release={period.release} showAnswers={period.showAnswers} />
        <ErrorText state={state} />
        <button type="submit" disabled={pending} className={secondaryButtonClass}>
          {pending ? "Saving…" : "Save"}
        </button>
      </form>
    </BrowserOnly>
  );
}
