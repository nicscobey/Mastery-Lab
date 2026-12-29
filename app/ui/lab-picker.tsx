"use client";

import { useState, type FormEvent } from "react";
import { reach } from "@/app/ui/reach";
import { useTransition } from "@/app/ui/use-transition";
import { okToAssign, useAssignedToast } from "@/app/ui/assign-button";
import { AssignNow } from "@/app/ui/assign-now";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LabPicture } from "@/app/ui/labs/lab-picture";
import { StatusBadge } from "@/app/ui/student-class-list";
import { assignWords, type AssignRow } from "@/lib/assign-words";
import { addLabToUnit } from "@/lib/lab-actions";
import { usesBoneList } from "@/lib/labs/dissection/labs";
import { labRunHref, labsForPicker, labSourceLine, type LabInfo } from "@/lib/labs/registry";
import { subjectLabel } from "@/lib/school-year";
import { KindIcon } from "@/app/ui/kind-tag";

// The lab picker (docs/redesign-phase-7-plan.md §1, decision 9): the STEMwise
// catalog filtered to the class's subject, with Show all labs. Preview opens
// the lab as a student sees it (nothing saved); Add puts it at the end of the
// unit. Coming-soon labs can't be added; they're greyed out, except one that's
// ready to preview (it keeps its Preview button). It replaces the old teacher
// Labs page's library. "Assign now" (optional) assigns the lab to
// the ticked periods in the same step.

export function LabPicker({
  lessons = false,
  courseId,
  unitId,
  unitTitle,
  catalog,
  subject,
  periods,
  gradeCategories,
  onDone,
  onAdded,
}: {
  /** Lessons in place of labs. */
  lessons?: boolean;
  courseId: string;
  /** Null = No unit. */
  unitId: string | null;
  unitTitle: string;
  catalog: LabInfo[];
  subject: string;
  /** The class's live periods, for Assign now. */
  periods: { id: string; label: string }[];
  gradeCategories: { categories: { id: string; name: string }[]; labDefault: string | null };
  onDone: () => void;
  /** Added without assigning it (assigning says so itself). */
  onAdded?: (name: string) => void;
}) {
  const what = lessons ? "lesson" : "lab";
  const ofSubject = labsForPicker(subject, false, catalog);
  // With no lab in the class's subject yet, start with every lab.
  const [showAll, setShowAll] = useState(ofSubject.length === 0);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [assign, setAssign] = useState(false);
  const [rows, setRows] = useState<AssignRow[]>([]);
  const count = rows.length;
  const [now] = useState(() => Date.now());
  const assigned = useAssignedToast(courseId, "lab");
  const [, startTransition] = useTransition();
  const labs = labsForPicker(subject, showAll, catalog);

  // Each card's Add is a submit button carrying its lab id; the Assign now
  // fields (if used) go with it.
  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const formData = new FormData(e.currentTarget, submitter);
    if (assign && !(await okToAssign(rows, null))) return;
    setAdding(String(formData.get("labId") ?? ""));
    setError(null);
    startTransition(async () => {
      const result = await reach(addLabToUnit(courseId, unitId, formData));
      setAdding(null);
      const ids = result?.assignedIds ?? [];
      if (ids.length) assigned(`${lessons ? "Lesson" : "Lab"} added and assigned to ${ids.length} ${ids.length === 1 ? "period" : "periods"}`, ids);
      if (result?.error) setError(result.error);
      else {
        if (!ids.length) onAdded?.(catalog.find((l) => l.id === formData.get("labId"))?.name ?? `The ${what}`);
        onDone();
      }
    });
  };
  const words = assignWords(rows, now).button;
  const addLabel = !assign ? `Add to ${unitTitle}` : count === 0 ? "Choose periods" : `Add, then ${words[0].toLowerCase()}${words.slice(1)}`;

  return (
    <form
      onSubmit={(e) => void add(e)}
      aria-labelledby="lab-picker-title"
      className="panel p-5"
      data-testid="lab-picker"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="lab-picker-title" className="text-base font-semibold text-slate-900">
            Add a {what} to {unitTitle}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {lessons ? (
              "Each one teaches a topic, practices it with the student, then asks six questions. Play it yourself first; nothing is saved."
            ) : (
              <>
                {showAll ? "Every STEMwise lab." : `STEMwise labs for ${subjectLabel(subject)}.`} Preview one to see it as a student does; nothing is saved.
              </>
            )}
          </p>
        </div>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={showAll}
              onChange={(e) => setShowAll(e.target.checked)}
              className="accent-brand-600"
              data-testid="lab-picker-show-all"
            />
            Show all {what}s
          </label>
          <button type="button" onClick={onDone} className={secondaryButtonClass}>
            Close
          </button>
        </div>
      </div>

      <div className="mt-4">
        <AssignNow
          kind="lab"
          lesson={lessons}
          periods={periods}
          assign={assign}
          onAssignChange={setAssign}
          onRowsChange={setRows}
          categories={gradeCategories.categories}
          defaultCategoryId={gradeCategories.labDefault}
        />
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" data-testid="lab-picker-error">
          {error}
        </p>
      )}

      {labs.length === 0 ? (
        <p className="mt-4 empty-state px-4 py-5 text-sm">
          No STEMwise {what}s for {subjectLabel(subject)} yet. Turn on Show all {what}s to see the others.
        </p>
      ) : (
        <ul className="mt-4 grid gap-4 md:grid-cols-2">
          {labs.map((lab) => {
            const ready = lab.status === "available";
            const previewable = ready || lab.preview === true;
            return (
              <li
                key={lab.id}
                className={`flex overflow-hidden rounded-lg border border-itemline`}
                data-testid="lab-picker-card"
                data-available={ready}
              >
                {lessons ? (
                  <span className="flex w-24 shrink-0 items-center justify-center bg-brand-600 text-white">
                    <KindIcon kind="lesson" className="size-10" />
                  </span>
                ) : (
                  <LabPicture lab={lab} className="w-24 shrink-0" />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-2 p-4">
                  <div>
                    <p className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                      {lab.name}
                      {!ready && <StatusBadge tone="slate">Coming soon</StatusBadge>}
                    </p>
                    <p className="text-xs text-slate-500">
                      {lab.unit} · {lessons ? `about ${lab.minutes} min` : labSourceLine(lab)}
                      {showAll && lab.subject !== subject ? ` · ${subjectLabel(lab.subject)}` : ""}
                    </p>
                  </div>
                  <p className="text-sm text-slate-600">{lab.teacherSummary}</p>
                  {previewable && (
                    <div className="mt-auto flex flex-wrap gap-2">
                      <a
                        href={labRunHref(lab.id, "guided", { preview: true, ...(usesBoneList(lab.id) && { courseId }) })}
                        target="_blank"
                        rel="noopener"
                        className={secondaryButtonClass}
                      >
                        {lessons ? "Play it" : "Preview"}
                      </a>
                      {ready && (
                        <button
                          type="submit"
                          name="labId"
                          value={lab.id}
                          disabled={adding !== null || (assign && count === 0)}
                          className={primaryButtonClass}
                          data-testid="lab-picker-add"
                        >
                          {adding === lab.id ? "Adding…" : addLabel}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </form>
  );
}
