"use client";

import { useId, useState } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { isoToLocalInput, localInputToIso, useInBrowser } from "@/app/ui/local-time";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import {
  createAssignment,
  extendDeadline,
  setPracticeDueDate,
  setReferenceSheets,
  updateAssignment,
} from "@/lib/assignment-actions";
import { SHEETS, type SheetId } from "@/lib/reference-sheets/registry";

type State = { error?: string; saved?: boolean } | undefined;

const DEFAULT_QUESTIONS_PER_ATTEMPT = 10;

export function ErrorText({ state }: { state: State }) {
  if (state?.error) {
    return (
      <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
        {state.error}
      </p>
    );
  }
  return state?.saved ? (
    <p role="status" className="text-sm text-accent-700">
      Saved.
    </p>
  ) : null;
}

/** A datetime-local input whose ISO value is submitted under `name`. */
export function DateTimeField({
  name,
  label,
  hint,
  initial = null,
  required = false,
  onChange,
}: {
  name: string;
  label: string;
  hint?: string;
  initial?: string | null;
  required?: boolean;
  /** The time as an ISO string, or null while it's empty. */
  onChange?: (value: string | null) => void;
}) {
  const id = useId();
  const [local, setLocal] = useState(() => isoToLocalInput(initial));
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      {hint && <p className="mt-0.5 text-sm text-slate-500">{hint}</p>}
      <input
        id={id}
        type="datetime-local"
        required={required}
        value={local}
        onChange={(e) => {
          setLocal(e.target.value);
          onChange?.(localInputToIso(e.target.value) || null);
        }}
        className={`${inputClass} max-w-xs`}
      />
      <input type="hidden" name={name} value={localInputToIso(local)} />
    </div>
  );
}

/** "Reference sheets allowed": one checkbox per sheet in the registry, submitted as `referenceSheets`. */
export function ReferenceSheetChoices({
  initial = [],
  during = "practice",
  disabled = false,
}: {
  initial?: SheetId[];
  /** Where students use them: "practice" or "the test". */
  during?: string;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="text-sm font-medium text-slate-700">Reference sheets allowed</legend>
      <p className="mt-0.5 text-sm text-slate-500">
        Students can open these during {during} without leaving full screen. None are allowed unless you choose them.
      </p>
      <div className="mt-2 space-y-2">
        {SHEETS.map((s) => (
          <label key={s.id} className="flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              name="referenceSheets"
              value={s.id}
              defaultChecked={initial.includes(s.id)}
              className="mt-0.5 accent-brand-600"
            />
            <span>
              <span className="font-medium text-slate-900">{s.title}</span>
              <span className="block text-slate-500">{s.description}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function BrowserOnly({ children }: { children: React.ReactNode }) {
  // Time inputs use the viewer's time zone, which the server doesn't know.
  return useInBrowser() ? <>{children}</> : <div className="h-40" aria-busy="true" data-drawing="" />;
}

// ---------------------------------------------------------------------------

/** `defaultSheets`: the class's course default for practice (Class settings › Course defaults). */
export function AssignForm(props: { reviewId: string; classes: { id: string; label: string }[]; defaultSheets?: SheetId[] }) {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return (
    <BrowserOnly>
      <AssignFields key={generation} {...props} onSubmit={markSubmitted} />
    </BrowserOnly>
  );
}

function AssignFields({
  reviewId,
  classes,
  defaultSheets,
  onSubmit,
}: {
  reviewId: string;
  classes: { id: string; label: string }[];
  defaultSheets?: SheetId[];
  onSubmit: () => void;
}) {
  const id = useId();
  const [state, action, pending] = useActionState(createAssignment.bind(null, reviewId), undefined);
  const [chosen, setChosen] = useState<string[]>(() => (classes.length === 1 ? [classes[0].id] : []));
  const [mode, setMode] = useState<"formative" | "graded">("formative");
  const [opensNow, setOpensNow] = useState(true);

  return (
    <form action={action} onSubmit={onSubmit} className="space-y-5">
      <fieldset>
        <legend className="text-sm font-medium text-slate-700">Periods</legend>
        <p className="mt-0.5 text-sm text-slate-500">
          Each period gets the same settings. You can change them for one period later.
        </p>
        <div className="mt-2 space-y-1.5">
          {classes.map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-sm text-slate-800">
              <input
                type="checkbox"
                name="classId"
                value={c.id}
                checked={chosen.includes(c.id)}
                onChange={(e) =>
                  setChosen((cur) => (e.target.checked ? [...cur, c.id] : cur.filter((x) => x !== c.id)))
                }
                className="accent-brand-600"
              />
              {c.label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-medium text-slate-700">Type</legend>
        <input type="hidden" name="mode" value={mode} />
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {(
            [
              ["formative", "Practice", "No grade. The due date is just a guide and can change any time."],
              ["graded", "Graded", "Needs a due date. Grades are finalized after it; the deadline can only be extended."],
            ] as const
          ).map(([value, title, text]) => (
            <label
              key={value}
              className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm ${
                mode === value ? "border-brand-500 bg-brand-50" : "border-slate-200"
              }`}
            >
              <input
                type="radio"
                name={`${id}-mode`}
                checked={mode === value}
                onChange={() => setMode(value)}
                className="mt-0.5 accent-brand-600"
              />
              <span>
                <span className="font-medium text-slate-900">{title}</span>
                <span className="block text-slate-600">{text}</span>
              </span>
            </label>
          ))}
        </div>
        <p className="mt-2 text-sm text-slate-500">The type can&rsquo;t be changed once a period has the practice.</p>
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
            <DateTimeField name="opensAt" label="Opening time" required />
          </div>
        )}
      </fieldset>

      <DateTimeField
        name="dueAt"
        label={mode === "graded" ? "Due" : "Due (optional)"}
        hint={mode === "graded" ? "The grade is the best score reached by this time." : undefined}
        required={mode === "graded"}
      />

      <ReferenceSheetChoices initial={defaultSheets ?? []} />

      {/* Practice is a continuous loop: the stored per-attempt count is unused. */}
      <input type="hidden" name="questionsPerAttempt" value={DEFAULT_QUESTIONS_PER_ATTEMPT} />

      <ErrorText state={state} />
      <button type="submit" disabled={pending || chosen.length === 0} aria-busy={pending} className={primaryButtonClass}>
        {pending
          ? "Adding…"
          : chosen.length === 0
            ? "Choose a period"
            : `Assign to ${chosen.length} ${chosen.length === 1 ? "period" : "periods"}`}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------

export function AssignmentSettingsForm({
  assignmentId,
  opensAt,
  questionsPerAttempt,
}: {
  assignmentId: string;
  opensAt: string;
  questionsPerAttempt: number;
}) {
  const [state, action, pending] = useActionState(updateAssignment.bind(null, assignmentId), undefined);
  return (
    <BrowserOnly>
      <form action={action} className="space-y-4">
        <DateTimeField name="opensAt" label="Opens" initial={opensAt} required />
        <input type="hidden" name="questionsPerAttempt" value={questionsPerAttempt} />
        <ErrorText state={state} />
        <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
          {pending ? "Saving…" : "Save settings"}
        </button>
      </form>
    </BrowserOnly>
  );
}

export function ReferenceSheetsForm({ assignmentId, allowed }: { assignmentId: string; allowed: SheetId[] }) {
  const [state, action, pending] = useActionState(setReferenceSheets.bind(null, assignmentId), undefined);
  return (
    <form action={action} className="space-y-4">
      <ReferenceSheetChoices initial={allowed} />
      <ErrorText state={state} />
      <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
        {pending ? "Saving…" : "Save reference sheets"}
      </button>
    </form>
  );
}

export function PracticeDueForm({ assignmentId, dueAt }: { assignmentId: string; dueAt: string | null }) {
  const [state, action, pending] = useActionState(setPracticeDueDate.bind(null, assignmentId), undefined);
  return (
    <BrowserOnly>
      <form action={action} className="space-y-4">
        <DateTimeField
          name="dueAt"
          label="Due date"
          hint="A guide for students. Leave empty for no due date."
          initial={dueAt}
        />
        <ErrorText state={state} />
        <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
          {pending ? "Saving…" : "Save due date"}
        </button>
      </form>
    </BrowserOnly>
  );
}

export function ExtendDeadlineForm(props: { assignmentId: string; dueAt: string }) {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return (
    <BrowserOnly>
      <ExtendFields key={generation} {...props} onSubmit={markSubmitted} />
    </BrowserOnly>
  );
}

function ExtendFields({
  assignmentId,
  dueAt,
  onSubmit,
}: {
  assignmentId: string;
  dueAt: string;
  onSubmit: () => void;
}) {
  const id = useId();
  const [state, action, pending] = useActionState(extendDeadline.bind(null, assignmentId), undefined);
  const [reason, setReason] = useState("");
  return (
    <form action={action} onSubmit={onSubmit} className="space-y-4">
      <DateTimeField name="dueAt" label="New deadline" hint="Must be later than the current one." initial={dueAt} required />
      <div>
        <label htmlFor={`${id}-reason`} className="block text-sm font-medium text-slate-700">
          Reason
        </label>
        <p className="mt-0.5 text-sm text-slate-500">Kept in the audit trail. Students never see it.</p>
        <input
          id={`${id}-reason`}
          name="reason"
          type="text"
          required
          maxLength={1000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className={inputClass}
        />
      </div>
      <ErrorText state={state} />
      <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
        {pending ? "Extending…" : "Extend for the whole period"}
      </button>
    </form>
  );
}
