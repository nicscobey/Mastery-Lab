"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { UnitPicker } from "@/app/ui/student-settings";

/** The Grades tab's unit picker and "Only what counts for a grade" checkbox. Each change is a new address. */
export function GradesFilters({
  units,
  unit,
  unitHref,
  onlyGraded,
  toggleHref,
}: {
  units: { id: string; title: string }[];
  unit: string;
  /** Address for each unit choice (unit id, "none", "all"). */
  unitHref: Record<string, string>;
  onlyGraded: boolean;
  /** The same view with the checkbox flipped. */
  toggleHref: string;
}) {
  const router = useRouter();
  // Flips at once; the page re-renders (and remounts this, keyed by the value) when the address changes.
  const [checked, setChecked] = useState(onlyGraded);
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 sideways:flex-nowrap sideways:gap-x-3">
      <UnitPicker units={units} value={unit} hrefFor={unitHref} />
      <label className="inline-flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={checked}
          onChange={() => {
            setChecked(!checked);
            router.push(toggleHref);
          }}
          className="size-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
        />
        Only what counts for a grade
      </label>
    </div>
  );
}
