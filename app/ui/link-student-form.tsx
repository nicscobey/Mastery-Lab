"use client";

import { useActionState, useId } from "react";
import { inputClass, primaryButtonClass } from "@/app/ui/form-styles";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import { linkFamilyCode, type LinkResult } from "@/lib/family-actions";

// An observer enters the code their student made.
export function LinkStudentForm() {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return <Fields key={generation} onSubmit={markSubmitted} />;
}

function Fields({ onSubmit }: { onSubmit: () => void }) {
  const id = useId();
  const [state, action, pending] = useActionState<LinkResult, FormData>(linkFamilyCode, {});
  return (
    <form action={action} onSubmit={onSubmit} className="space-y-3" data-testid="link-student-form">
      <div>
        <label htmlFor={`${id}-family-code`} className="block text-sm font-medium text-slate-700">
          Observer code
        </label>
        <input
          id={`${id}-family-code`}
          name="code"
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={12}
          required
          placeholder="e.g. K7M P3X"
          className={`${inputClass} font-mono uppercase tracking-widest placeholder:font-sans placeholder:normal-case placeholder:tracking-normal`}
        />
        <p className="mt-1.5 text-sm text-slate-600">The student makes the code in their Profile, under Observers. It works once, for 7 days.</p>
      </div>
      {state.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
      {state.linked && (
        <p role="status" className="rounded-lg bg-accent-50 px-3 py-2 text-sm text-accent-800">
          {state.linked} is added.
        </p>
      )}
      <button type="submit" disabled={pending} aria-busy={pending} className={primaryButtonClass}>
        {pending ? "Adding…" : "Add student"}
      </button>
    </form>
  );
}
