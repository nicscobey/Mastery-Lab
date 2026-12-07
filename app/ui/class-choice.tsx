"use client";

import { useId, useState } from "react";
import { inputClass } from "@/app/ui/form-styles";

export type ClassChoiceOption = { id: string; name: string; units: { id: string; title: string }[] };

/**
 * Where a new practice or skill goes: a class and a unit (empty = No unit).
 * From + New on a class page both are known and shown as text; otherwise the
 * teacher chooses. Posts "course" and "unit".
 */
export function ClassChoice({
  classes,
  courseId,
  unitId,
}: {
  classes: ClassChoiceOption[];
  courseId: string | null;
  unitId: string | null;
}) {
  const id = useId();
  const fixed = classes.find((c) => c.id === courseId);
  const [course, setCourse] = useState(fixed?.id ?? (classes.length === 1 ? classes[0].id : ""));
  const [unit, setUnit] = useState(fixed && fixed.units.some((u) => u.id === unitId) ? (unitId ?? "") : "");
  const chosen = classes.find((c) => c.id === course);

  if (fixed) {
    const unitTitle = fixed.units.find((u) => u.id === unit)?.title;
    return (
      <p className="text-sm text-slate-600">
        <input type="hidden" name="course" value={fixed.id} />
        <input type="hidden" name="unit" value={unit} />
        In <span className="font-medium text-slate-900">{fixed.name}</span>
        {" · "}
        {unitTitle ?? "No unit"}
      </p>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label htmlFor={`${id}-course`} className="block text-sm font-medium text-slate-700">
          Class
        </label>
        <select
          id={`${id}-course`}
          name="course"
          required
          value={course}
          onChange={(e) => {
            setCourse(e.target.value);
            setUnit("");
          }}
          className={inputClass}
        >
          {classes.length !== 1 && <option value="">Choose a class</option>}
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-unit`} className="block text-sm font-medium text-slate-700">
          Unit
        </label>
        <select
          id={`${id}-unit`}
          name="unit"
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
          disabled={!chosen || chosen.units.length === 0}
          className={inputClass}
        >
          <option value="">No unit</option>
          {chosen?.units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.title}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
