"use client";

import { useId, useState } from "react";
import { Card } from "@/app/ui/card";
import { LetterScale } from "@/app/ui/letter-scale";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { setCourseLetters } from "@/lib/letters-actions";
import type { CourseGrading } from "@/lib/letters-data";

/** Class settings › Letter grades: the class's switch, and the scale its school set. */
export function LetterSetting({ courseId, initial }: { courseId: string; initial: CourseGrading }) {
  const id = useId();
  const [on, setOn] = useState(initial.show);
  const save = useAutosave(async (value: boolean) => setCourseLetters(courseId, value));
  return (
    <Card title="Letter grades">
      <div className="space-y-4 px-5 py-4" data-testid="letter-setting">
        <div className="flex flex-wrap items-center gap-3">
          <input
            id={id}
            type="checkbox"
            role="switch"
            className="size-4 accent-brand-600"
            checked={on}
            onChange={() => {
              setOn(!on);
              save.saveNow(!on);
            }}
          />
          <label htmlFor={id} className="text-sm font-medium text-slate-800">
            Show letter grades
          </label>
          <SavedCheck state={save.state} error={save.error} />
        </div>
        <p className="text-sm text-slate-600">
          {on ? "You and your students see a letter beside the class grade. Single items keep their percent or points." : "You and your students see the class grade as a percent only."}
        </p>
        <div>
          <p className="mb-2 text-sm font-medium text-slate-900">
            Set by your school{initial.own && " for this class"}
          </p>
          <LetterScale letters={initial} />
        </div>
        {initial.semesters.length > 0 && (
          <div data-testid="semester-rules-text">
            <p className="mb-1 text-sm font-medium text-slate-900">Semesters, set by your school{initial.own && " for this class"}</p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
              {initial.semesters.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}
