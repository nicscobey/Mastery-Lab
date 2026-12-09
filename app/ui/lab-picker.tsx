"use client";

import { useState, useTransition } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LabPicture } from "@/app/ui/labs/lab-catalog";
import { StatusBadge } from "@/app/ui/student-class-list";
import { addLabActivity } from "@/lib/lab-actions";
import { labRunHref, labsForPicker, labSourceLine, type LabInfo } from "@/lib/labs/registry";
import { subjectLabel } from "@/lib/school-year";

// The lab picker (docs/redesign-phase-7-plan.md §1, decision 9): the STEMwise
// catalog filtered to the class's subject, with Show all labs. Preview opens
// the lab as a student sees it (nothing saved); Add puts it at the end of the
// unit. Coming-soon labs are greyed out and can't be added. It replaces the
// old teacher Labs page's library.

export function LabPicker({
  courseId,
  unitId,
  unitTitle,
  catalog,
  subject,
  onDone,
}: {
  courseId: string;
  /** Null = No unit. */
  unitId: string | null;
  unitTitle: string;
  catalog: LabInfo[];
  subject: string;
  onDone: () => void;
}) {
  const ofSubject = labsForPicker(subject, false, catalog);
  // With no lab in the class's subject yet, start with every lab.
  const [showAll, setShowAll] = useState(ofSubject.length === 0);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const labs = labsForPicker(subject, showAll, catalog);

  const add = (labId: string) => {
    setAdding(labId);
    startTransition(async () => {
      const result = await addLabActivity(courseId, unitId, labId);
      setAdding(null);
      if (result?.error) setError(result.error);
      else onDone();
    });
  };

  return (
    <section
      aria-labelledby="lab-picker-title"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      data-testid="lab-picker"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="lab-picker-title" className="text-base font-semibold text-slate-900">
            Add a lab to {unitTitle}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {showAll ? "Every STEMwise lab." : `STEMwise labs for ${subjectLabel(subject)}.`} Preview one to see it as a
            student does; nothing is saved.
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
            Show all labs
          </label>
          <button type="button" onClick={onDone} className="text-sm font-medium text-slate-600 hover:text-slate-900">
            Close
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {labs.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
          No STEMwise labs for {subjectLabel(subject)} yet. Turn on Show all labs to see the others.
        </p>
      ) : (
        <ul className="mt-4 grid gap-4 md:grid-cols-2">
          {labs.map((lab) => {
            const ready = lab.status === "available";
            return (
              <li
                key={lab.id}
                className={`flex overflow-hidden rounded-xl border ${ready ? "border-slate-200" : "border-slate-200 opacity-60"}`}
                data-testid="lab-picker-card"
                data-available={ready}
              >
                <LabPicture lab={lab} className="w-24 shrink-0" />
                <div className="flex min-w-0 flex-1 flex-col gap-2 p-4">
                  <div>
                    <p className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                      {lab.name}
                      {!ready && <StatusBadge tone="slate">Coming soon</StatusBadge>}
                    </p>
                    <p className="text-xs text-slate-500">
                      {lab.unit} · {labSourceLine(lab)}
                      {showAll && lab.subject !== subject ? ` · ${subjectLabel(lab.subject)}` : ""}
                    </p>
                  </div>
                  <p className="text-sm text-slate-600">{lab.teacherSummary}</p>
                  {ready && (
                    <div className="mt-auto flex flex-wrap gap-2">
                      <a
                        href={labRunHref(lab.id, "guided", { preview: true })}
                        target="_blank"
                        rel="noopener"
                        className={secondaryButtonClass}
                      >
                        Preview
                      </a>
                      <button
                        type="button"
                        onClick={() => add(lab.id)}
                        disabled={adding !== null}
                        className={primaryButtonClass}
                        data-testid="lab-picker-add"
                      >
                        {adding === lab.id ? "Adding…" : `Add to ${unitTitle}`}
                      </button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
