"use client";

import { confirmSubmit } from "@/app/ui/confirm";
import { useId, useState } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { inputClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import {
  addPeriod,
  mergeCourses,
  renamePeriod,
  updateCourse,
  type SimpleState,
} from "@/lib/class-actions";
import { courseFormDefaults } from "@/lib/course-form";
import { formatSchoolYear, SUBJECTS } from "@/lib/school-year";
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

/** A class's name, subject and color (My Classes). Its school year and when it meets are the admin's (Admin › Classes). */
export function EditCourseForm({ course }: { course: { id: string; name: string; subject: string; schoolYear: string; color: string } }) {
  const id = useId();
  const [state, action, pending] = useActionState(updateCourse.bind(null, course.id), undefined);
  const { key, values } = courseFormDefaults(state?.values, course);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="schoolYear" value={course.schoolYear} />
      <div key={key} className="space-y-4">
        <div>
          <label htmlFor={`${id}-name`} className="block text-sm font-medium text-slate-700">
            Class name
          </label>
          <input id={`${id}-name`} name="name" type="text" required maxLength={120} defaultValue={values.name} className={inputClass} />
        </div>
        <div>
          <label htmlFor={`${id}-subject`} className="block text-sm font-medium text-slate-700">
            Subject
          </label>
          <select id={`${id}-subject`} name="subject" required defaultValue={values.subject} className={inputClass}>
            {SUBJECTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>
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

export function MergeForm({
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
