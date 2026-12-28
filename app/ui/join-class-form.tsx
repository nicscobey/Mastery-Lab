"use client";

import { useId } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { joinClass } from "@/lib/class-actions";
import { inputClass, primaryButtonClass } from "@/app/ui/form-styles";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";

export function JoinClassForm() {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return <JoinClassFormFields key={generation} onSubmit={markSubmitted} />;
}

function JoinClassFormFields({ onSubmit }: { onSubmit: () => void }) {
  const id = useId();
  const [state, action, pending] = useActionState(joinClass, undefined);

  return (
    <form action={action} onSubmit={onSubmit} className="space-y-3">
      <div>
        <label htmlFor={`${id}-class-code`} className="block text-sm font-medium text-slate-700">
          Class code
        </label>
        <input
          id={`${id}-class-code`}
          name="code"
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          required
          placeholder="e.g. K7MP3XQ9"
          className={`${inputClass} font-mono uppercase tracking-widest placeholder:font-sans placeholder:normal-case placeholder:tracking-normal`}
        />
      </div>
      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
      {state?.joined && (
        <p role="status" className="rounded-lg bg-accent-50 px-3 py-2 text-sm text-accent-800">
          You joined {state.joined}.
        </p>
      )}
      <button type="submit" disabled={pending} aria-busy={pending} className={primaryButtonClass}>
        {pending ? "Joining…" : "Join class"}
      </button>
    </form>
  );
}
