"use client";

import { useId, useState } from "react";
import { NotDefault } from "@/app/ui/assessment-settings";
import { Card } from "@/app/ui/card";
import { SchoolSets } from "@/app/ui/school-sets";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { setScoreComparison } from "@/lib/grades-page-actions";
import { MIN_SCORES } from "@/lib/score-comparison";

/** Class settings › Class comparison: whether students see how the class did on each score (docs/grades-page-design.md). */
export function ComparisonSetting({ courseId, initial, fixed = false }: { courseId: string; initial: boolean; /** The school decides it for every class. */ fixed?: boolean }) {
  const id = useId();
  const [on, setOn] = useState(initial);
  const save = useAutosave(async (value: boolean) => setScoreComparison(courseId, value));
  return (
    <Card title="Class comparison">
      <div className="space-y-3 px-5 py-4 text-sm" data-testid="comparison-setting">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <label className="inline-flex min-h-11 items-center gap-2 font-medium text-slate-900">
            <input
              type="checkbox"
              role="switch"
              checked={on}
              disabled={fixed}
              aria-describedby={`${id}-help`}
              onChange={() => {
                setOn(!on);
                save.saveNow(!on);
              }}
            />
            Show how the class did on each score
          </label>
          {!on && !fixed && <NotDefault />}
          <SavedCheck state={save.state} error={save.error} />
        </div>
        {fixed && <SchoolSets />}
        <ul id={`${id}-help`} className="list-disc space-y-1 pl-5 text-slate-700">
          <li>Students and their observers see it when they open a score.</li>
          <li>It compares all your periods of this class together.</li>
          <li>It shows only once at least {MIN_SCORES} students have a score.</li>
          <li>It never shows names, and never compares class grades.</li>
          <li>Each student can also hide it for themselves.</li>
        </ul>
      </div>
    </Card>
  );
}
