"use client";

import { useId, useState, useTransition } from "react";
import { NotDefault } from "@/app/ui/assessment-settings";
import { Card } from "@/app/ui/card";
import { useInBrowser } from "@/app/ui/local-time";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { COURSE_GRADE_VIEWS, type CourseGradeView, type GradeView } from "@/lib/grade-view";
import { setCourseGradeView, setGradesByPeriod, setItemGradeView } from "@/lib/grade-view-actions";

/** In an item's column on Grades: its scores as percent or points. Saved for the item; its scores don't change. */
export function ItemGradeView({ courseId, activityId, title, view }: { courseId: string; activityId: string; title: string; view: GradeView }) {
  const ready = useInBrowser();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const pick = (next: GradeView) =>
    start(async () => {
      const r = await setItemGradeView(courseId, activityId, next);
      setError(r.error ?? null);
    });
  return (
    <>
      <span role="group" aria-label={`Show ${title} scores as`} className="mt-1.5 inline-flex overflow-hidden rounded-md border border-slate-400 text-xs">
        {(["percent", "points"] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            disabled={!ready || pending}
            onClick={() => view !== v && pick(v)}
            className={`px-2 py-0.5 font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600 ${
              view === v ? "bg-slate-700 text-white" : "bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            {v === "percent" ? "Percent" : "Points"}
          </button>
        ))}
      </span>
      {error && (
        <span role="alert" className="mt-1 block text-xs text-red-700">
          {error}
        </span>
      )}
    </>
  );
}

/** Grades, all periods: a group for each period, or one list by name. Saved for the class. */
export function GroupByPeriod({ courseId, initial }: { courseId: string; initial: boolean }) {
  const ready = useInBrowser();
  const [on, setOn] = useState(initial);
  const save = useAutosave(async (value: boolean) => setGradesByPeriod(courseId, value));
  return (
    <span className="inline-flex items-center gap-2 text-sm text-slate-700">
      <label className="inline-flex items-center gap-2">
        <input
          type="checkbox"
          checked={on}
          disabled={!ready}
          onChange={() => {
            setOn(!on);
            save.saveNow(!on);
          }}
          className="size-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
        />
        Group by period
      </label>
      <SavedCheck state={save.state} error={save.error} />
    </span>
  );
}

/** Class settings › Grades page: how scores are written unless an item says otherwise. */
export function GradeViewSetting({ courseId, initial }: { courseId: string; initial: CourseGradeView }) {
  const id = useId();
  const [view, setView] = useState(initial);
  const save = useAutosave(async (value: CourseGradeView) => setCourseGradeView(courseId, value));
  return (
    <Card title="Grades page">
      <div className="grid gap-2 px-5 py-4 sm:grid-cols-[14rem_1fr] sm:items-start" data-testid="grade-view-setting">
        <span id={`${id}-label`} className="text-sm font-medium text-slate-700">
          Show scores as
        </span>
        <div className="space-y-1">
          <div role="radiogroup" aria-labelledby={`${id}-label`} aria-describedby={`${id}-help`} className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            {COURSE_GRADE_VIEWS.map((c) => (
              <label key={c.id} className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`${id}-view`}
                  checked={view === c.id}
                  onChange={() => {
                    setView(c.id);
                    save.saveNow(c.id);
                  }}
                />
                {c.label}
              </label>
            ))}
            {view !== "mixed" && <NotDefault />}
            <SavedCheck state={save.state} error={save.error} />
          </div>
          <p id={`${id}-help`} className="text-sm text-slate-500">
            Only you see this; no score changes. You can switch any one item at the top of its column in Grades, and it keeps your choice.
          </p>
        </div>
      </div>
    </Card>
  );
}
