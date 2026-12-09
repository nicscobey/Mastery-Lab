"use client";

import { useActionState, useId, useState } from "react";
import { BrowserOnly, DateTimeField, ErrorText } from "@/app/ui/assignment-forms";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import { createLabAssignments, setLabStudentDeadline, updateLabAssignment } from "@/lib/lab-actions";

// Assigning a lab to periods and changing one period's dates
// (docs/redesign-phase-7-plan.md §2, decisions 2-4). An assigned lab is
// always done in Guided mode; free play stays open to everyone and never counts.

function GradedChoice({ graded, onChange, locked = false }: { graded: boolean; onChange: (g: boolean) => void; locked?: boolean }) {
  const id = useId();
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-700">Grade</legend>
      <input type="hidden" name="graded" value={graded ? "graded" : "not_graded"} />
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {(
          [
            [true, "Graded", "Needs a due date. The best score handed in by then counts; a later better score shows as late."],
            [false, "Not graded", "A warm-up or practice run. Students see their score; it doesn't count in averages."],
          ] as const
        ).map(([value, title, text]) => (
          <label
            key={title}
            className={`flex gap-3 rounded-lg border p-3 text-sm ${graded === value ? "border-brand-500 bg-brand-50" : "border-slate-200"} ${
              locked ? "cursor-not-allowed opacity-70" : "cursor-pointer"
            }`}
          >
            <input
              type="radio"
              name={`${id}-graded`}
              checked={graded === value}
              disabled={locked}
              onChange={() => onChange(value)}
              className="mt-0.5 accent-brand-600"
            />
            <span>
              <span className="font-medium text-slate-900">{title}</span>
              <span className="block text-slate-600">{text}</span>
            </span>
          </label>
        ))}
      </div>
      {locked && <p className="mt-2 text-sm text-slate-500">Students have started this lab, so this can&rsquo;t change.</p>}
    </fieldset>
  );
}

/** Assign the lab to one or more periods that don't have it yet, with the same settings. */
export function LabAssignForm(props: { courseId: string; activityId: string; periods: { id: string; label: string }[] }) {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return (
    <BrowserOnly>
      <LabAssignFields key={generation} {...props} onSubmit={markSubmitted} />
    </BrowserOnly>
  );
}

function LabAssignFields({
  courseId,
  activityId,
  periods,
  onSubmit,
}: {
  courseId: string;
  activityId: string;
  periods: { id: string; label: string }[];
  onSubmit: () => void;
}) {
  const id = useId();
  const [state, action, pending] = useActionState(createLabAssignments.bind(null, courseId, activityId), undefined);
  const [chosen, setChosen] = useState<string[]>(() => periods.map((p) => p.id));
  const [graded, setGraded] = useState(true);
  const [opensNow, setOpensNow] = useState(true);

  return (
    <form action={action} onSubmit={onSubmit} className="space-y-5" data-testid="lab-assign-form">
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

      <GradedChoice graded={graded} onChange={setGraded} />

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
            <DateTimeField name="opensAt" label="Opening time" required />
          </div>
        )}
      </fieldset>

      <DateTimeField name="dueAt" label={graded ? "Due" : "Due (optional)"} required={graded} />

      <p className="text-sm text-slate-500">Students do an assigned lab in Guided mode. Free play stays open to them and never counts.</p>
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

/** One period's dates, and Graded / Not graded until the first attempt. */
export function LabAssignmentEditForm({
  courseId,
  labAssignmentId,
  opensAt,
  dueAt,
  graded: initialGraded,
  started,
}: {
  courseId: string;
  labAssignmentId: string;
  opensAt: string;
  dueAt: string | null;
  graded: boolean;
  started: boolean;
}) {
  const [state, action, pending] = useActionState(updateLabAssignment.bind(null, courseId, labAssignmentId), undefined);
  const [graded, setGraded] = useState(initialGraded);
  return (
    <BrowserOnly>
      <form action={action} className="space-y-4" data-testid="lab-edit-form">
        <GradedChoice graded={graded} onChange={setGraded} locked={started} />
        <div className="flex flex-wrap gap-4">
          <DateTimeField name="opensAt" label="Opens" initial={opensAt} required />
          <DateTimeField name="dueAt" label={graded ? "Due" : "Due (optional)"} initial={dueAt} required={graded} />
        </div>
        <ErrorText state={state} />
        <button type="submit" disabled={pending} className={secondaryButtonClass}>
          {pending ? "Saving…" : "Save"}
        </button>
      </form>
    </BrowserOnly>
  );
}

/** A later deadline for one student (graded labs); Remove goes back to the period's. */
export function LabExtendForm({
  courseId,
  labAssignmentId,
  studentId,
  extendedTo,
}: {
  courseId: string;
  labAssignmentId: string;
  studentId: string;
  extendedTo: string | null;
}) {
  const [state, action, pending] = useActionState(setLabStudentDeadline.bind(null, courseId, labAssignmentId, studentId), undefined);
  const [, clear, clearing] = useActionState(setLabStudentDeadline.bind(null, courseId, labAssignmentId, studentId), undefined);
  return (
    <BrowserOnly>
      <div className="space-y-2">
        <form action={action} className="flex flex-wrap items-end gap-3">
          <DateTimeField name="dueAt" label="New deadline" initial={extendedTo} required />
          <button type="submit" disabled={pending} className={secondaryButtonClass}>
            {pending ? "Saving…" : "Extend"}
          </button>
        </form>
        {extendedTo && (
          <form action={clear}>
            <input type="hidden" name="dueAt" value="" />
            <button type="submit" disabled={clearing} className="text-sm font-medium text-slate-600 hover:text-slate-900">
              {clearing ? "Removing…" : "Remove the extension"}
            </button>
          </form>
        )}
        <ErrorText state={state} />
      </div>
    </BrowserOnly>
  );
}
