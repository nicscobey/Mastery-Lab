"use client";

import Link from "next/link";
import { useActionState, useId, useState } from "react";
import { ClassChoice, type ClassChoiceOption } from "@/app/ui/class-choice";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import { saveObjective } from "@/lib/question-bank-actions";
import { inputClass, primaryButtonClass } from "@/app/ui/form-styles";

type Objective = { id: string; code: string | null; title: string; description: string | null };
type Placement = {
  classes: ClassChoiceOption[];
  courseId: string | null;
  unitId: string | null;
  cancelHref?: string;
  submitLabel?: string;
};

/** Editing an objective, or (with `placement`) creating a skill in a class. */
export function ObjectiveForm({ objective, placement }: { objective?: Objective; placement?: Placement }) {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return <ObjectiveFields key={generation} objective={objective} placement={placement} onSubmit={markSubmitted} />;
}

function ObjectiveFields({
  objective,
  placement,
  onSubmit,
}: {
  objective?: Objective;
  placement?: Placement;
  onSubmit: () => void;
}) {
  const id = useId();
  const [state, action, pending] = useActionState(
    saveObjective.bind(null, objective?.id ?? null),
    undefined,
  );
  // Controlled, so a server-side error doesn't wipe what was typed.
  const [title, setTitle] = useState(objective?.title ?? "");
  const [code, setCode] = useState(objective?.code ?? "");
  const [description, setDescription] = useState(objective?.description ?? "");
  const cancelHref = objective ? `/question-bank/${objective.id}` : (placement?.cancelHref ?? "/question-bank");

  return (
    <form action={action} onSubmit={onSubmit} className="space-y-4">
      {!objective && placement && (
        <ClassChoice classes={placement.classes} courseId={placement.courseId} unitId={placement.unitId} />
      )}
      <div>
        <label htmlFor={`${id}-title`} className="block text-sm font-medium text-slate-700">
          Title
        </label>
        <input
          id={`${id}-title`}
          name="title"
          type="text"
          required
          maxLength={200}
          placeholder="e.g. Solve two-step linear equations"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={`${id}-code`} className="block text-sm font-medium text-slate-700">
          Code <span className="font-normal text-slate-400">(optional)</span>
        </label>
        <input
          id={`${id}-code`}
          name="code"
          type="text"
          maxLength={40}
          placeholder="e.g. A.REI.3"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={`${id}-description`} className="block text-sm font-medium text-slate-700">
          Description <span className="font-normal text-slate-400">(optional)</span>
        </label>
        <textarea
          id={`${id}-description`}
          name="description"
          rows={3}
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={inputClass}
        />
      </div>
      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
      <div className="flex items-center gap-4">
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : objective ? "Save changes" : (placement?.submitLabel ?? "Create objective")}
        </button>
        <Link href={cancelHref} className="text-sm font-medium text-slate-600 hover:text-slate-900">
          Cancel
        </Link>
      </div>
    </form>
  );
}
