"use client";

import { useId, useState } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { useTransition } from "@/app/ui/use-transition";
import { MissingDue, okToAssign, useAssignedToast } from "@/app/ui/assign-button";
import { BrowserOnly, DateTimeField, ErrorText } from "@/app/ui/assignment-forms";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { PICK_CATEGORY } from "@/app/ui/item-grading";
import { NeverSeeIt, useWhoPlan, WhoTable } from "@/app/ui/who";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import { assignWords } from "@/lib/assign-words";
import { acceptLateLabWork, createLabAssignments, setLabStudentDeadline, updateLabAssignment, type LabFormState } from "@/lib/lab-actions";

// Assigning a lab to periods and changing one period's dates
// (docs/redesign-phase-7-plan.md §2, decisions 2-4). An assigned lab is
// always done in Guided mode.

/** How a lab is graded in a period: on its score, on completion, or not at all. */
export type LabGrading = "score" | "completion" | "none";
/** The value the Grade choice sends (lib/lab-actions.ts reads it). */
const GRADED_VALUE: Record<LabGrading, string> = { score: "graded", completion: "completion", none: "not_graded" };
const GRADING_CHOICES: [LabGrading, string, string][] = [
  ["score", "Score", "Needs a due date. The best score handed in by then counts; a later better score shows as late."],
  ["completion", "Completion", "Needs a due date. Handing in a guided run by then gets full credit, whatever the score. Students still get their full report."],
  ["none", "Not graded", "A warm-up or practice run. Students see their score; it doesn't count in averages."],
];
/** A lesson's choices: finishing it is the usual grade, and only its six end questions make a score. */
const LESSON_CHOICES: typeof GRADING_CHOICES = [
  ["completion", "Completion", "Finishing by the due date earns full points, whatever the score. You still see every score."],
  ["score", "Score", "The six questions at the end. The best score by the due date counts. Mistakes in practice never do."],
  ["none", "Not graded", "Extra practice. You still see how everyone did."],
];
export const gradingOf = (graded: boolean, completion: boolean): LabGrading => (!graded ? "none" : completion ? "completion" : "score");

/** Score / Completion / Not graded (also in Assign now, app/ui/assign-now.tsx). */
export function LabGradingChoice({ grading, onChange, locked = false, lesson = false }: { grading: LabGrading; onChange: (g: LabGrading) => void; locked?: boolean; lesson?: boolean }) {
  const id = useId();
  return (
    <fieldset data-testid="lab-grading">
      <legend className="text-sm font-medium text-slate-700">Grade</legend>
      <input type="hidden" name="graded" value={GRADED_VALUE[grading]} />
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        {(lesson ? LESSON_CHOICES : GRADING_CHOICES).map(([value, title, text]) => (
          <label
            key={value}
            className={`flex gap-3 rounded-lg border p-3 text-sm ${grading === value ? "border-brand-500 bg-brand-50" : "border-slate-200"} ${
              locked ? "cursor-not-allowed opacity-70" : "cursor-pointer"
            }`}
          >
            <input
              type="radio"
              name={`${id}-graded`}
              value={value}
              checked={grading === value}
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
      {locked && <p className="mt-2 text-sm text-slate-500">Students have started this {lesson ? "lesson" : "lab"}, so this can&rsquo;t change.</p>}
    </fieldset>
  );
}

function CategoryFirst() {
  return (
    <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="category-first">
      Graded work needs a category. Pick one above, under In the class grade, or choose Not graded.
    </p>
  );
}

/** Assign the lab to one or more periods that don't have it yet, with the same settings. */
/** `defaultGrading`: the class's course default for labs (Class settings › Course defaults). */
export function LabAssignForm(props: {
  courseId: string;
  activityId: string;
  periods: { id: string; label: string }[];
  defaultGrading?: "score" | "completion";
  /** The class has gradebook categories and the lab isn't in one: it can't be graded yet. */
  needsCategory?: boolean;
  lesson?: boolean;
}) {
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
  defaultGrading,
  needsCategory = false,
  lesson = false,
  onSubmit,
}: {
  courseId: string;
  activityId: string;
  periods: { id: string; label: string }[];
  defaultGrading?: "score" | "completion";
  needsCategory?: boolean;
  lesson?: boolean;
  onSubmit: () => void;
}) {
  const id = useId();
  const assigned = useAssignedToast(courseId, "lab");
  const [state, setState] = useState<LabFormState>(undefined);
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);
  // Nothing ticked in advance: the teacher picks who gets it.
  const who = useWhoPlan("lab");
  const [chosen, setChosen] = useState<string[]>(() => periods.flatMap((p) => (p.id === who.start ? [p.id] : [])));
  const [grading, setGrading] = useState<LabGrading>(lesson ? "completion" : (defaultGrading ?? "score"));
  const graded = grading !== "none";
  const [opensNow, setOpensNow] = useState(true);
  const [opensAt, setOpensAt] = useState<string | null>(null);
  const [dueAt, setDueAt] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const picked = periods.filter((p) => chosen.includes(p.id));
  const usual = { opensAt: opensNow ? null : opensAt, dueAt };
  const whoProblem = picked.map((p) => who.problem(p.id, usual, now)).find(Boolean) ?? null;
  const students = who.count(chosen);
  const rows = picked.map((p) => ({ label: p.label, opensAt: opensNow ? null : opensAt, dueAt }));

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    if (!(await okToAssign(rows, { courseId, kind: "lab", itemId: activityId }, students))) return;
    onSubmit();
    setDone(false);
    startTransition(async () => {
      const r = await createLabAssignments(courseId, activityId, formData, Object.fromEntries(picked.map((p) => [p.id, who.payload(p.id, usual)])));
      setState(r);
      setChosen([]);
      setDone(!!r?.assignedIds?.length);
      if (r?.assignedIds?.length) assigned(`Assigned to ${r.assignedIds.length} ${r.assignedIds.length === 1 ? "period" : "periods"}`, r.assignedIds);
    });
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-5" data-testid="lab-assign-form">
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

      <LabGradingChoice grading={grading} onChange={setGrading} lesson={lesson} />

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
            <DateTimeField name="opensAt" label="Opening time" required onChange={setOpensAt} />
          </div>
        )}
      </fieldset>

      <DateTimeField name="dueAt" label={graded ? "Due" : "Due (optional)"} required={graded} onChange={setDueAt} />

      <WhoTable plan={who} periods={picked} />
      {rows.length > 0 && <NeverSeeIt plan={who} />}
      <p className="text-sm text-slate-500">{lesson ? "Late work follows your class’s late policy. Students can redo the six questions, with new ones, as often as they want." : "Students do an assigned lab in Guided mode."}</p>
      {graded && needsCategory && <CategoryFirst />}
      <MissingDue rows={rows} now={now} />
      <ErrorText state={state} />
      <button type="submit" disabled={pending || rows.length === 0 || (graded && needsCategory) || whoProblem !== null} aria-busy={pending} className={primaryButtonClass}>
        {pending
          ? done ? "✓ Assigned" : "Assigning…"
          : graded && needsCategory
            ? PICK_CATEGORY
            : assignWords(rows, now, { students }).button}
      </button>
      {whoProblem && <p className="text-xs text-slate-600">{whoProblem}</p>}
      {who.popUp}
    </form>
  );
}

/** One period's dates, and Score / Completion / Not graded until the first attempt. */
export function LabAssignmentEditForm({
  courseId,
  labAssignmentId,
  opensAt,
  dueAt,
  graded: initialGraded,
  completion: initialCompletion,
  started,
  needsCategory = false,
  lesson = false,
}: {
  courseId: string;
  labAssignmentId: string;
  opensAt: string;
  dueAt: string | null;
  graded: boolean;
  completion: boolean;
  started: boolean;
  needsCategory?: boolean;
  lesson?: boolean;
}) {
  const [state, action, pending] = useActionState(updateLabAssignment.bind(null, courseId, labAssignmentId), undefined);
  const [grading, setGrading] = useState<LabGrading>(() => gradingOf(initialGraded, initialCompletion));
  const graded = grading !== "none";
  // Already graded with no category: its dates can still change (Grades asks for one).
  const blocked = needsCategory && graded && !initialGraded;
  return (
    <BrowserOnly>
      <form action={action} className="space-y-4" data-testid="lab-edit-form">
        <LabGradingChoice grading={grading} onChange={setGrading} locked={started} lesson={lesson} />
        <div className="flex flex-wrap gap-4">
          <DateTimeField name="opensAt" label="Opens" initial={opensAt} required />
          <DateTimeField name="dueAt" label={graded ? "Due" : "Due (optional)"} initial={dueAt} required={graded} />
        </div>
        {blocked && <CategoryFirst />}
        <ErrorText state={state} />
        <button type="submit" disabled={pending || blocked} aria-busy={pending} className={secondaryButtonClass}>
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
          <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
            {pending ? "Saving…" : "Extend"}
          </button>
        </form>
        {extendedTo && (
          <form action={clear}>
            <input type="hidden" name="dueAt" value="" />
            <button type="submit" disabled={clearing} className="btn btn-plain">
              {clearing ? "Removing…" : "Remove the extension"}
            </button>
          </form>
        )}
        <ErrorText state={state} />
      </div>
    </BrowserOnly>
  );
}

/**
 * "Accept late work" on a Late lab (Grades, the lab's period results):
 * confirms first, then moves the student's deadline to just after their
 * latest hand-in, so it counts as on time.
 */
export function AcceptLateWork({ courseId, labAssignmentId, studentId, name }: { courseId: string; labAssignmentId: string; studentId: string; name: string }) {
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState(acceptLateLabWork.bind(null, courseId, labAssignmentId, studentId), undefined);
  if (state?.saved) return null;
  return (
    <div className="mt-1" data-testid="accept-late">
      {confirming ? (
        <form action={action} className="space-y-1.5 rounded-md bg-amber-50 p-2 text-xs text-amber-900 ring-1 ring-amber-200" role="group" aria-label="Accept late work">
          <span className="block font-medium">Count {name}&rsquo;s late hand-in as on time?</span>
          <span className="flex gap-2">
            <button type="submit" disabled={pending} aria-busy={pending} className="rounded bg-brand-600 px-2 py-1 font-semibold text-white hover:bg-brand-700" data-testid="accept-late-yes">
              {pending ? "Saving…" : "Count it"}
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="rounded px-2 py-1 font-medium text-slate-700 hover:bg-white">
              Cancel
            </button>
          </span>
          {state?.error && <span className="block text-red-700" role="alert">{state.error}</span>}
        </form>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className="text-xs font-medium text-brand-700 hover:underline" data-testid="accept-late-button">
          Accept late work
        </button>
      )}
    </div>
  );
}
