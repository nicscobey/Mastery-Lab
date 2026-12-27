"use client";

import { useId } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { addWithCode, openCode, type CodeState } from "@/lib/join-actions";

/** Types the code from a letter or message: on /join it opens the invitation; `add` puts its students on the account that's signed in. */
function CodeForm({ action: send, button, busy }: { action: (prev: CodeState, form: FormData) => Promise<CodeState>; button: string; busy: string }) {
  const id = useId();
  const [state, action, pending] = useActionState<CodeState, FormData>(send, {});
  return (
    <form action={action} className="space-y-3" noValidate data-testid="code-form">
      <div>
        <label htmlFor={id} className="block text-sm font-semibold text-slate-900">
          Invitation code
        </label>
        <input
          id={id}
          name="code"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          defaultValue={state.typed}
          key={state.typed}
          aria-invalid={state.error ? true : undefined}
          aria-describedby={state.error ? `${id}-error` : undefined}
          placeholder="K7MP 3XRT"
          className="box-input mt-1 w-full px-3 font-mono text-lg uppercase tracking-widest"
        />
      </div>
      {state.error && (
        <p id={`${id}-error`} role="alert" className="font-semibold text-red-800">
          {state.error}
        </p>
      )}
      <button type="submit" className="btn btn-main w-full" disabled={pending} aria-busy={pending}>
        {pending ? busy : button}
      </button>
    </form>
  );
}

export const OpenCode = () => <CodeForm action={openCode} button="Continue" busy="Checking…" />;
export const AddWithCode = () => <CodeForm action={addWithCode} button="Add student" busy="Adding…" />;
