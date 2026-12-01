"use client";

import Link from "next/link";
import { useActionState, useId } from "react";
import { createClass } from "@/lib/class-actions";
import { inputClass, primaryButtonClass } from "@/app/ui/form-styles";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";

export function CreateClassForm() {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return <CreateClassFormFields key={generation} onSubmit={markSubmitted} />;
}

function CreateClassFormFields({ onSubmit }: { onSubmit: () => void }) {
  const id = useId();
  const [state, action, pending] = useActionState(createClass, undefined);

  return (
    <form action={action} onSubmit={onSubmit} className="space-y-4">
      <div>
        <label htmlFor={`${id}-name`} className="block text-sm font-medium text-slate-700">
          Class name
        </label>
        <input
          id={`${id}-name`}
          name="name"
          type="text"
          required
          maxLength={120}
          placeholder="e.g. Algebra I"
          defaultValue={state?.values?.name}
          className={inputClass}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-section`} className="block text-sm font-medium text-slate-700">
            Section <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <input
            id={`${id}-section`}
            name="section"
            type="text"
            maxLength={60}
            placeholder="e.g. Period 2"
            defaultValue={state?.values?.section}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor={`${id}-schoolYear`} className="block text-sm font-medium text-slate-700">
            School year <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <input
            id={`${id}-schoolYear`}
            name="schoolYear"
            type="text"
            maxLength={20}
            placeholder="e.g. 2026–27"
            defaultValue={state?.values?.schoolYear}
            className={inputClass}
          />
        </div>
      </div>
      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
      <div className="flex items-center gap-4">
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Creating…" : "Create class"}
        </button>
        <Link href="/classes" className="text-sm font-medium text-slate-600 hover:text-slate-900">
          Cancel
        </Link>
      </div>
    </form>
  );
}
