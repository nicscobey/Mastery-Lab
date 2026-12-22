"use client";

import { useState, useTransition } from "react";
import { moveActivity } from "@/lib/unit-actions";

/**
 * "Move to…" for a practice's unit, on the practice page: the same move as on
 * the Units tab (phase 3 plan, decision 6). It goes to the end of the unit.
 */
export function PracticeUnitMenu({
  courseId,
  activityId,
  unitId,
  units,
}: {
  courseId: string;
  activityId: string;
  unitId: string | null;
  units: { id: string; title: string }[];
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const destinations = [...units, { id: "", title: "No unit" }].filter((u) => (u.id || null) !== unitId);
  if (destinations.length === 0) return null;
  return (
    <span className="inline-flex items-center gap-2">
      <select
        aria-label="Move to another unit"
        value=""
        disabled={pending} aria-busy={pending}
        onChange={(e) => {
          const target = e.target.value === "none" ? null : e.target.value;
          startTransition(async () => {
            const result = await moveActivity(courseId, activityId, target, null);
            setError(result?.error ?? null);
          });
        }}
        className="h-7 rounded-md border border-slate-200 bg-white px-1.5 text-xs text-slate-600 hover:bg-slate-50"
      >
        <option value="">{pending ? "Moving…" : "Move to…"}</option>
        {destinations.map((u) => (
          <option key={u.id || "none"} value={u.id || "none"}>
            {u.title}
          </option>
        ))}
      </select>
      {error && (
        <span role="alert" className="text-xs text-red-700">
          {error}
        </span>
      )}
    </span>
  );
}
