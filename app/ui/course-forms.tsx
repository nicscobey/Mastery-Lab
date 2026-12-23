"use client";

import { confirmSubmit } from "@/app/ui/confirm";
import Link from "next/link";
import { useActionState, useId, useState } from "react";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LateChoiceField } from "@/app/ui/late-choice";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import {
  addPeriod,
  createCourse,
  mergeCourses,
  renamePeriod,
  updateCourse,
  type SimpleState,
} from "@/lib/class-actions";
import { courseFormDefaults, RUNS, type CourseValues, type Runs } from "@/lib/course-form";
import { managePeriodsPath } from "@/lib/paths";
import { formatSchoolYear, SUBJECTS } from "@/lib/school-year";
import type { LateChoice } from "@/lib/late-policy";
import { guessSubject } from "@/lib/subject-guess";
import { CLASS_COLORS } from "@/lib/student-home";

// Forms for classes and their periods (docs/navigation-redesign-tech.md,
// phase 1). On screen a `courses` row is a "class" and a `classes` row is a
// "period".

function Message({ state, savedText = "Saved." }: { state: SimpleState; savedText?: string }) {
  if (state?.error) {
    return (
      <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
        {state.error}
      </p>
    );
  }
  return state?.saved ? (
    <p role="status" className="text-sm text-accent-700">
      {savedText}
    </p>
  ) : null;
}

/** CourseFields, remounted (by key) with the saved or typed values after each submit. */
function KeyedCourseFields({ returned, fallback, guess = false }: { returned: CourseValues | undefined; fallback: CourseValues; guess?: boolean }) {
  const { key, values } = courseFormDefaults(returned, fallback);
  return <CourseFields key={key} defaults={values} guess={guess} />;
}

function CourseFields({
  defaults,
  guess = false,
}: {
  defaults: CourseValues;
  /** A new class: the subject starts empty and follows the name until the teacher picks one. */
  guess?: boolean;
}) {
  const id = useId();
  const [subject, setSubject] = useState(defaults.subject);
  // Guessing stops once the teacher has picked (or the form came back with a subject).
  const [picked, setPicked] = useState(!guess || defaults.subject !== "");
  const [guessed, setGuessed] = useState(false);
  return (
    <>
      <div>
        <label htmlFor={`${id}-name`} className="block text-sm font-medium text-slate-700">
          Class name
        </label>
        <input
          id={`${id}-name`}
          name="name"
          type="text"
          required
          maxLength={120}
          placeholder="e.g. Honors Chemistry"
          defaultValue={defaults.name}
          onChange={
            picked
              ? undefined
              : (e) => {
                  const next = guessSubject(e.target.value);
                  setSubject(next ?? "");
                  setGuessed(next !== null);
                }
          }
          className={inputClass}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-subject`} className="block text-sm font-medium text-slate-700">
            Subject
          </label>
          <select
            id={`${id}-subject`}
            name="subject"
            required
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value);
              setPicked(true);
              setGuessed(false);
            }}
            aria-describedby={guessed ? `${id}-subject-guessed` : undefined}
            className={inputClass}
          >
            {subject === "" && (
              <option value="" disabled>
                Choose a subject
              </option>
            )}
            {SUBJECTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          {guessed && (
            <p id={`${id}-subject-guessed`} className="mt-1 text-xs text-slate-500" data-testid="subject-guessed">
              Guessed from the name. Change it if it&rsquo;s wrong.
            </p>
          )}
        </div>
        <div>
          <label htmlFor={`${id}-year`} className="block text-sm font-medium text-slate-700">
            School year
          </label>
          <input
            id={`${id}-year`}
            name="schoolYear"
            type="text"
            maxLength={20}
            placeholder="e.g. 2026-27"
            defaultValue={formatSchoolYear(defaults.schoolYear)}
            className={inputClass}
          />
        </div>
      </div>
      <div>
        <label htmlFor={`${id}-runs`} className="block text-sm font-medium text-slate-700">
          Runs
        </label>
        <select id={`${id}-runs`} name="runs" defaultValue={defaults.runs ?? "year"} aria-describedby={`${id}-runs-hint`} className={`${inputClass} max-w-xs`}>
          {RUNS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <p id={`${id}-runs-hint`} className="mt-1 text-sm text-slate-500">
          An all-year class has a grade for each semester, once your school sets its dates.
        </p>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------

export function CreateCourseForm({ defaultYear }: { defaultYear: string }) {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return <CreateCourseFields key={generation} defaultYear={defaultYear} onSubmit={markSubmitted} />;
}

function CreateCourseFields({ defaultYear, onSubmit }: { defaultYear: string; onSubmit: () => void }) {
  const id = useId();
  const [state, action, pending] = useActionState(createCourse, undefined);
  const [periods, setPeriods] = useState<{ key: number; value: string }[]>(() =>
    (state?.values?.periods.length ? state.values.periods : ["Period 1"]).map((value, key) => ({ key, value })),
  );
  const [nextKey, setNextKey] = useState(periods.length);
  const [late, setLate] = useState<LateChoice>(state?.values?.late ?? "full");
  const [latePercent, setLatePercent] = useState(state?.values?.latePercent ?? "10");

  return (
    <form action={action} onSubmit={onSubmit} className="space-y-5">
      <KeyedCourseFields
        returned={state?.values}
        fallback={{ name: "", subject: "", schoolYear: defaultYear }}
        guess
      />
      <fieldset>
        <legend className="text-sm font-medium text-slate-700">Periods</legend>
        <p className="mt-0.5 text-sm text-slate-500">Each period gets its own roster and class code.</p>
        <ul className="mt-2 space-y-2">
          {periods.map((p, i) => (
            <li key={p.key} className="flex items-center gap-2">
              <label htmlFor={`${id}-period-${p.key}`} className="sr-only">
                Period {i + 1} name
              </label>
              <input
                id={`${id}-period-${p.key}`}
                name="period"
                type="text"
                maxLength={60}
                value={p.value}
                onChange={(e) =>
                  setPeriods((list) => list.map((x) => (x.key === p.key ? { ...x, value: e.target.value } : x)))
                }
                className={`${inputClass} mt-0 max-w-xs`}
              />
              {periods.length > 1 && (
                <button
                  type="button"
                  onClick={() => setPeriods((list) => list.filter((x) => x.key !== p.key))}
                  className="rounded px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
                  aria-label={`Remove ${p.value || `period ${i + 1}`}`}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
        {periods.length < 20 && (
          <button
            type="button"
            onClick={() => {
              setPeriods((list) => [...list, { key: nextKey, value: `Period ${list.length + 1}` }]);
              setNextKey((k) => k + 1);
            }}
            className={`${secondaryButtonClass} mt-3`}
          >
            + Add a period
          </button>
        )}
      </fieldset>
      <LateChoiceField value={late} onChange={setLate} name="late" hint="You can change this, and set a grade for missing work, in Class settings.">
        {late === "off" && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
            <label htmlFor={`${id}-late-percent`} className="sr-only">
              Percent off for each day late
            </label>
            <input
              id={`${id}-late-percent`}
              name="latePercent"
              inputMode="decimal"
              value={latePercent}
              onChange={(e) => setLatePercent(e.target.value)}
              className={`${inputClass} mt-0 w-20 text-right`}
            />
            % off for each day late
          </div>
        )}
      </LateChoiceField>
      <Message state={state} />
      <div className="flex items-center gap-4">
        <button type="submit" disabled={pending} aria-busy={pending} className={primaryButtonClass}>
          {pending ? "Creating…" : "Create class"}
        </button>
        <Link href="/classes" className="btn btn-plain">
          Cancel
        </Link>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// The actions on a class card in My Classes: one panel open at a time.

type Panel = "edit" | "merge" | null;

export function CourseActions({
  course,
  mergeTargets,
}: {
  course: { id: string; name: string; subject: string; schoolYear: string; color: string; runs: Runs; archived: boolean };
  /** The teacher's other open classes in the same school year. */
  mergeTargets: { id: string; name: string }[];
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const toggle = (p: Panel) => setPanel((cur) => (cur === p ? null : p));
  const button = (p: Exclude<Panel, null>, label: string) => (
    <button
      type="button"
      onClick={() => toggle(p)}
      aria-expanded={panel === p}
      className="rounded-md px-2 py-1 text-sm font-medium text-slate-700 hover:bg-slate-100"
    >
      {label}
    </button>
  );

  return (
    <div>
      <div className="flex flex-wrap gap-1">
        {button("edit", "Edit class")}
        {!course.archived && (
          <Link
            href={managePeriodsPath(course.id)}
            className="rounded-md px-2 py-1 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Manage periods
          </Link>
        )}
        {mergeTargets.length > 0 && button("merge", "Merge with another class…")}
      </div>
      {panel && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
          {panel === "edit" && <EditCourseForm course={course} />}
          {panel === "merge" && <MergeForm course={course} targets={mergeTargets} onDone={() => setPanel(null)} />}
        </div>
      )}
    </div>
  );
}

function EditCourseForm({
  course,
}: {
  course: { id: string; name: string; subject: string; schoolYear: string; color: string; runs: Runs };
}) {
  const [state, action, pending] = useActionState(updateCourse.bind(null, course.id), undefined);
  return (
    <form action={action} className="space-y-4">
      <KeyedCourseFields returned={state?.values} fallback={course} />
      <ColorField key={state?.values?.color ?? course.color} value={state?.values?.color ?? course.color} />
      <Message state={state} />
      <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
        {pending ? "Saving…" : "Save class"}
      </button>
    </form>
  );
}

/** Add one period to a class (My Classes and Manage periods). */
export function AddPeriodForm({ courseId }: { courseId: string }) {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return <AddPeriodFields key={generation} courseId={courseId} onSubmit={markSubmitted} />;
}

function AddPeriodFields({ courseId, onSubmit }: { courseId: string; onSubmit: () => void }) {
  const id = useId();
  const [state, action, pending] = useActionState(addPeriod.bind(null, courseId), undefined);
  return (
    <form action={action} onSubmit={onSubmit} className="space-y-3">
      <div>
        <label htmlFor={`${id}-period`} className="block text-sm font-medium text-slate-700">
          New period
        </label>
        <p className="mt-0.5 text-sm text-slate-500">It gets its own roster and class code.</p>
        <input
          id={`${id}-period`}
          name="period"
          type="text"
          required
          maxLength={60}
          placeholder="e.g. Period 6"
          className={`${inputClass} max-w-xs`}
        />
      </div>
      <Message state={state} savedText="Period added." />
      <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
        {pending ? "Adding…" : "Add period"}
      </button>
    </form>
  );
}

function MergeForm({
  course,
  targets,
  onDone,
}: {
  course: { id: string; name: string; schoolYear: string };
  targets: { id: string; name: string }[];
  onDone: () => void;
}) {
  const id = useId();
  const [into, setInto] = useState(targets[0]?.id ?? "");
  const [state, action, pending] = useActionState(mergeCourses.bind(null, course.id), undefined);
  const target = targets.find((t) => t.id === into);
  return (
    <form
      action={action}
      className="space-y-3"
    >
      <div>
        <label htmlFor={`${id}-into`} className="block text-sm font-medium text-slate-700">
          Move {course.name}&rsquo;s periods into
        </label>
        <p className="mt-0.5 text-sm text-slate-500">
          For two classes that should be one. Only classes from {formatSchoolYear(course.schoolYear)} are listed.
        </p>
        <select
          id={`${id}-into`}
          name="into"
          value={into}
          onChange={(e) => setInto(e.target.value)}
          className={`${inputClass} max-w-sm`}
        >
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      <Message state={state} savedText="Merged." />
      <div className="flex gap-3">
        <button
          type="submit"
          disabled={pending || !into} aria-busy={pending}
          className={secondaryButtonClass}
          onClick={confirmSubmit({
            message:
              `Move every period of ${course.name} into ${target?.name ?? "that class"}? ` +
              `${course.name} will be left empty and archived. Students, their work and join codes don't change.`,
            action: "Move periods",
          })}
        >
          {pending ? "Merging…" : "Merge"}
        </button>
        <button type="button" onClick={onDone} className="btn btn-plain">
          Cancel
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------

/** The class color students see beside its name on their Home (docs/due-days-design.md §5.3). */
function ColorField({ value }: { value: string }) {
  return (
    <fieldset>
      <legend className="block text-sm font-medium text-slate-700">Class color</legend>
      <p className="text-sm text-slate-500">Students see it beside the class name on their Home.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {Object.entries(CLASS_COLORS).map(([name, c]) => (
          <label
            key={name}
            className="flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-300 bg-white px-2.5 py-1 text-sm text-slate-700 has-checked:border-slate-900 has-checked:ring-1 has-checked:ring-slate-900 has-focus-visible:outline-2 has-focus-visible:outline-brand-500"
          >
            <input type="radio" name="color" value={name} defaultChecked={name === value} className="sr-only" />
            <span aria-hidden="true" className="inline-block size-3 rounded-full" style={{ backgroundColor: c.hex }} />
            {c.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Rename one period (Manage periods). */
export function RenamePeriodForm({ periodId, label }: { periodId: string; label: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(renamePeriod.bind(null, periodId), undefined);
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-md px-2 py-1 text-sm font-medium text-slate-600 hover:bg-slate-100"
      >
        Rename period
      </button>
    );
  }
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <div>
        <label htmlFor={`${id}-period`} className="block text-sm font-medium text-slate-700">
          Period name
        </label>
        <input
          key={label}
          id={`${id}-period`}
          name="period"
          type="text"
          required
          maxLength={60}
          defaultValue={label}
          className={`${inputClass} max-w-xs`}
        />
      </div>
      <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="py-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        Done
      </button>
      <div className="basis-full">
        <Message state={state} />
      </div>
    </form>
  );
}
