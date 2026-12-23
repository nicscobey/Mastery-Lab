"use client";

import { useState } from "react";
import { UnitOverview } from "@/app/ui/unit-notes";
import { smallSecondaryButtonClass } from "@/app/ui/form-styles";

/** The unit's overview on the teacher's Overview tab: the same words, and the same editor, as on Units. */
export function UnitDescription({ courseId, unitId, html }: { courseId: string; unitId: string; html: string }) {
  const [editing, setEditing] = useState(false);
  return (
    <div data-testid="unit-description">
      <UnitOverview courseId={courseId} unitId={unitId} html={html} editing={editing} onDone={() => setEditing(false)} />
      {!editing && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm">
          <button type="button" className={smallSecondaryButtonClass} onClick={() => setEditing(true)}>
            {html ? "Edit unit description" : "Write a unit description"}
          </button>
          <span className="text-slate-600">It&rsquo;s the same description as on Units.</span>
        </div>
      )}
    </div>
  );
}
