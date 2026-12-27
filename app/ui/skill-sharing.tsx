"use client";

import { useId } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { inputClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { copySkill, shareSkill, type UnitState } from "@/lib/unit-actions";

type Choice = { id: string; name: string };

/** "Share with…" or "Copy to…": choose one of the teacher's other classes. */
export function SkillClassForm({
  kind,
  courseId,
  skillId,
  classes,
}: {
  kind: "share" | "copy";
  courseId: string;
  skillId: string;
  classes: Choice[];
}) {
  const id = useId();
  const action = kind === "share" ? shareSkill : copySkill;
  const [state, run, pending] = useActionState<UnitState, FormData>(action.bind(null, courseId, skillId), undefined);
  const label = kind === "share" ? "Share with another class" : "Copy to another class";
  return (
    <form action={run} className="space-y-2">
      <label htmlFor={`${id}-course`} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      <div className="flex flex-wrap items-end gap-2">
        {/* inputClass is full width; the wrapper sets the width so the button sits beside it. */}
        <div className="w-64 max-w-full">
          <select id={`${id}-course`} name="course" required defaultValue="" className={inputClass}>
          <option value="" disabled>
            Choose a class
          </option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          </select>
        </div>
        <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
          {kind === "share" ? (pending ? "Sharing…" : "Share") : pending ? "Copying…" : "Copy"}
        </button>
      </div>
      <p className="text-xs text-slate-500">
        {kind === "share"
          ? "The same skill and questions, in both classes. It goes under No unit there."
          : "A separate copy with its active and draft questions. Changes to one don't affect the other."}
      </p>
      {state?.saved && <p className="text-sm text-accent-700">Shared.</p>}
      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
    </form>
  );
}
