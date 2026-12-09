"use client";

import { useId, useState } from "react";
import { DateTimeField } from "@/app/ui/assignment-forms";

// "Assign now" (redesign, phase 7): when a lab is added to a unit, or a
// practice is published, the teacher can assign it in the same step. Left
// unticked, it's only added (planning). Ticked: the periods (all ticked), when
// it opens, the due date and Graded (on). One set of dates for the ticked
// periods; a period's own dates are changed on the lab's or practice's page.
// The same rules as assigning from that page apply (the database checks them).
//
// Field names match each kind's server action: labs send periodId and graded
// (graded / not_graded); practice sends classId, mode (graded / formative) and
// questionsPerAttempt. assign=1 says the section was used.

const GRADED_TEXT = {
  lab: {
    graded: "Needs a due date. The best score handed in by then counts; a later better score shows as late.",
    notGraded: "A warm-up or practice run. Students see their score; it doesn't count in averages.",
  },
  practice: {
    graded: "Needs a due date. Grades are finalized after it; the deadline can only be extended.",
    notGraded: "No grade. The due date is just a guide and can change any time.",
  },
} as const;

/** Practice is a continuous loop: the stored per-attempt count is unused. */
const DEFAULT_QUESTIONS_PER_ATTEMPT = 10;

export function AssignNow({
  kind,
  periods,
  assign,
  onAssignChange,
  onCountChange,
}: {
  kind: "lab" | "practice";
  /** The periods that can have it (live ones that don't yet). */
  periods: { id: string; label: string }[];
  assign: boolean;
  onAssignChange: (assign: boolean) => void;
  /** How many periods are ticked, for the button's words. */
  onCountChange?: (count: number) => void;
}) {
  const id = useId();
  const [chosen, setChosen] = useState<string[]>(() => periods.map((p) => p.id));
  const [graded, setGraded] = useState(true);
  const [opensNow, setOpensNow] = useState(true);
  if (periods.length === 0) return null;

  const choose = (next: string[]) => {
    setChosen(next);
    onCountChange?.(next.length);
  };
  const text = GRADED_TEXT[kind];

  return (
    <fieldset className="rounded-lg border border-slate-200 p-4" data-testid="assign-now">
      <legend className="sr-only">Assign now</legend>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={assign}
          onChange={(e) => onAssignChange(e.target.checked)}
          className="mt-0.5 accent-brand-600"
          data-testid="assign-now-toggle"
        />
        <span>
          <span className="font-medium text-slate-900">Assign now</span>
          <span className="block text-slate-600">
            {assign
              ? "One set of dates for the ticked periods. To give a period different dates, change it on the page afterwards."
              : kind === "lab"
                ? "Optional. Leave it off to just add it to the unit and assign it later."
                : "Optional. Leave it off to just publish it and assign it later."}
          </span>
        </span>
      </label>

      {assign && (
        <div className="mt-4 space-y-5 border-t border-slate-100 pt-4">
          <input type="hidden" name="assign" value="1" />
          {kind === "practice" && <input type="hidden" name="questionsPerAttempt" value={DEFAULT_QUESTIONS_PER_ATTEMPT} />}

          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Periods</legend>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
              {periods.map((p) => (
                <label key={p.id} className="flex items-center gap-2 text-sm text-slate-800">
                  <input
                    type="checkbox"
                    name={kind === "lab" ? "periodId" : "classId"}
                    value={p.id}
                    checked={chosen.includes(p.id)}
                    onChange={(e) => choose(e.target.checked ? [...chosen, p.id] : chosen.filter((x) => x !== p.id))}
                    className="accent-brand-600"
                  />
                  {p.label}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Grade</legend>
            {kind === "lab" ? (
              <input type="hidden" name="graded" value={graded ? "graded" : "not_graded"} />
            ) : (
              <input type="hidden" name="mode" value={graded ? "graded" : "formative"} />
            )}
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              {(
                [
                  [true, "Graded", text.graded],
                  [false, "Not graded", text.notGraded],
                ] as const
              ).map(([value, title, hint]) => (
                <label
                  key={title}
                  className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm ${
                    graded === value ? "border-brand-500 bg-brand-50" : "border-slate-200"
                  }`}
                >
                  <input
                    type="radio"
                    name={`${id}-graded`}
                    checked={graded === value}
                    onChange={() => setGraded(value)}
                    className="mt-0.5 accent-brand-600"
                  />
                  <span>
                    <span className="font-medium text-slate-900">{title}</span>
                    <span className="block text-slate-600">{hint}</span>
                  </span>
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
                <DateTimeField name="opensAt" label="Opening time" required />
              </div>
            )}
          </fieldset>

          <DateTimeField name="dueAt" label={graded ? "Due" : "Due (optional)"} required={graded} />
        </div>
      )}
    </fieldset>
  );
}
