"use client";

import Link from "next/link";
import { useId } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { Card } from "@/app/ui/card";
import { inputClass } from "@/app/ui/form-styles";
import { makeClass } from "@/lib/class-actions";
import { SUBJECTS } from "@/lib/school-year";

/** A teacher's new class, at a school that lets teachers make them. It starts with the school's usual choices. */
export function NewClassForm({ years }: { years: [string, string][] }) {
  const id = useId();
  const [state, action, pending] = useActionState(makeClass, undefined);
  const v = state?.values;
  return (
    <form action={action} noValidate className="max-w-2xl space-y-4 text-sm" data-testid="new-class-form" key={state?.error}>
      <Card title="About the class">
        <div className="grid gap-4 px-4 py-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor={`${id}-name`} className="block font-semibold">
              Class name
            </label>
            <input id={`${id}-name`} name="name" maxLength={120} autoComplete="off" placeholder="Honors Chemistry" defaultValue={v?.name} className={inputClass} />
          </div>
          <div>
            <label htmlFor={`${id}-subject`} className="block font-semibold">
              Subject
            </label>
            <select id={`${id}-subject`} name="subject" defaultValue={v?.subject ?? "chemistry"} className={inputClass}>
              {SUBJECTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-year`} className="block font-semibold">
              School year
            </label>
            <select id={`${id}-year`} name="schoolYear" defaultValue={v?.schoolYear ?? years[0][0]} className={inputClass}>
              {years.map(([y, label]) => (
                <option key={y} value={y}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor={`${id}-periods`} className="block font-semibold">
              Periods
            </label>
            <input id={`${id}-periods`} name="periods" autoComplete="off" placeholder="Period 1, Period 3" defaultValue={v?.periods} aria-describedby={`${id}-periods-help`} className={inputClass} />
            <p id={`${id}-periods-help`} className="mt-1 text-slate-600">
              With a comma between them. Students join one of them.
            </p>
          </div>
        </div>
      </Card>
      {state?.error && (
        <p role="alert" className="font-semibold text-red-800">
          {state.error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button type="submit" className="btn btn-main" disabled={pending} aria-busy={pending}>
          {pending ? "Making it…" : "Make the class"}
        </button>
        <Link href="/classes" className="btn btn-plain">
          Cancel
        </Link>
      </div>
    </form>
  );
}
