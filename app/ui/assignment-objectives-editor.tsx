"use client";

import { askConfirm } from "@/app/ui/confirm";
import Link from "next/link";
import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { addAssignmentObjectives, removeAssignmentObjective } from "@/lib/assignment-actions";

type Objective = { id: string; code: string | null; title: string };
const label = (o: Objective) => (o.code ? `${o.code} · ${o.title}` : o.title);

async function confirmAdd(mode: "formative" | "graded", studentsWithProgress: number, total: number) {
  if (mode !== "formative" || studentsWithProgress === 0) return true;
  return askConfirm({
    message: `Students' proficiency will be recalculated over ${total} skills. ` +
      `${studentsWithProgress} ${studentsWithProgress === 1 ? "student has" : "students have"} already practiced; ` +
      "their proficiency % will go down until they are proficient in the new skills. Continue?",
    action: "Add skills",
  });
}

/** Rules: docs/assignment-objectives-design.md §2. */
export function AssignmentObjectivesEditor({
  assignmentId,
  practiceHref,
  mode,
  live,
  historyExists,
  studentsWithProgress,
  objectives,
  addable,
  classLabel,
}: {
  classLabel: string;
  assignmentId: string;
  /** The practice page (to duplicate it for a retake). */
  practiceHref: string;
  mode: "formative" | "graded";
  live: boolean;
  historyExists: boolean;
  studentsWithProgress: number;
  objectives: (Objective & { addedAt: string | null })[];
  addable: (Objective & { inReview: boolean })[];
}) {
  const canAdd = live && (mode === "formative" || !historyExists);
  const canRemove = live && !historyExists && objectives.length > 1;
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(addable.filter((o) => o.inReview).map((o) => o.id)));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  async function add() {
    const ids = addable.filter((o) => chosen.has(o.id)).map((o) => o.id);
    if (ids.length === 0) return;
    if (!(await confirmAdd(mode, studentsWithProgress, objectives.length + ids.length))) return;
    setError(null);
    startTransition(async () => {
      const r = await addAssignmentObjectives(assignmentId, ids);
      if (r?.error) setError(r.error);
      else setOpen(false);
    });
  }

  async function remove(id: string) {
    if (!(await askConfirm({ message: `Remove this skill from ${classLabel}?`, action: "Remove skill" }))) return;
    setError(null);
    startTransition(async () => {
      const r = await removeAssignmentObjective(assignmentId, id);
      if (r?.error) setError(r.error);
    });
  }

  return (
    <div className="space-y-4" data-testid="objectives-editor">
      <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {objectives.map((o, i) => (
          <li key={o.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
            <span className="w-5 shrink-0 text-slate-400">{i + 1}</span>
            <span className="min-w-0 flex-1 text-slate-900">{label(o)}</span>
            {o.addedAt && (
              <span className="shrink-0 text-xs text-slate-500">
                added <LocalTime value={o.addedAt} dateOnly />
              </span>
            )}
            {canRemove && (
              <button
                type="button"
                onClick={() => remove(o.id)}
                disabled={pending} aria-busy={pending}
                className="shrink-0 rounded px-2 py-0.5 text-sm text-slate-500 hover:bg-slate-100"
                aria-label={`Remove ${o.title}`}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ol>

      {canAdd ? (
        open ? (
          <div className="space-y-3 rounded-lg border border-slate-200 p-4">
            {addable.length === 0 ? (
              <p className="text-sm text-slate-500">
                No other ready skills in this class. A skill needs at least 10 active questions.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {addable.map((o) => (
                  <li key={o.id}>
                    <label className="flex items-center gap-2 text-sm text-slate-800">
                      <input
                        type="checkbox"
                        checked={chosen.has(o.id)}
                        onChange={(e) =>
                          setChosen((s) => {
                            const next = new Set(s);
                            if (e.target.checked) next.add(o.id);
                            else next.delete(o.id);
                            return next;
                          })
                        }
                        className="accent-brand-600"
                      />
                      {label(o)}
                      {o.inReview && <span className="text-xs text-brand-700">in the review</span>}
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {mode === "formative" && studentsWithProgress > 0 && (
              <p className="text-sm text-amber-800">
                Students who have practiced will see their proficiency % recalculated over the new total.
              </p>
            )}
            <div className="flex gap-3">
              <button type="button" onClick={add} disabled={pending || chosen.size === 0} aria-busy={pending} className={primaryButtonClass}>
                {pending ? "Adding…" : `Add to ${classLabel}`}
              </button>
              <button type="button" onClick={() => setOpen(false)} className={secondaryButtonClass}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setOpen(true)} className={secondaryButtonClass}>
            Add skills
          </button>
        )
      ) : (
        live &&
        mode === "graded" &&
        historyExists && (
          <p className="text-sm text-slate-600">
            Students in {classLabel} have started this graded practice, so its skills are locked (grades are
            checked against them).{" "}
            <Link href={practiceHref} className="font-medium text-brand-700 hover:text-brand-800">
              Duplicate the practice
            </Link>{" "}
            and assign the copy to change skills.
          </p>
        )
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/** "Add to Period 3" for the practice's skills a period is missing. */
export function AddMissingObjectivesButton({
  assignmentId,
  mode,
  studentsWithProgress,
  currentCount,
  objectiveIds,
  classLabel,
}: {
  classLabel: string;
  assignmentId: string;
  mode: "formative" | "graded";
  studentsWithProgress: number;
  currentCount: number;
  objectiveIds: string[];
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="mt-2 space-y-2">
      <button
        type="button"
        disabled={pending} aria-busy={pending}
        onClick={async () => {
          if (!(await confirmAdd(mode, studentsWithProgress, currentCount + objectiveIds.length))) return;
          setError(null);
          startTransition(async () => {
            const r = await addAssignmentObjectives(assignmentId, objectiveIds);
            if (r?.error) setError(r.error);
          });
        }}
        className={secondaryButtonClass}
      >
        {pending ? "Adding…" : `Add to ${classLabel}`}
      </button>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
