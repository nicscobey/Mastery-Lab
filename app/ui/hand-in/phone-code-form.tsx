"use client";

import { useId } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { inputClass, primaryButtonClass } from "@/app/ui/form-styles";
import { redeemHandInPhoneCode } from "@/lib/hand-in-phone-actions";

/** "Type the code shown on your computer". */
export function PhoneCodeForm() {
  const id = useId();
  const [state, action, pending] = useActionState(redeemHandInPhoneCode, undefined);
  return (
    <form action={action} className="space-y-3" data-testid="phone-code-form">
      <h1 className="text-center text-lg font-semibold text-slate-900">Hand in from your phone</h1>
      <label htmlFor={id} className="block text-sm text-slate-700">
        Type the code shown on your computer
        <input
          id={id}
          name="code"
          defaultValue={state?.code ?? ""}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          inputMode="text"
          placeholder="KX4 29P"
          maxLength={12}
          className={`${inputClass} text-center font-mono text-2xl tracking-widest uppercase`}
          aria-describedby={state?.error ? `${id}-error` : undefined}
          data-testid="phone-code"
        />
      </label>
      {state?.error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-red-700" data-testid="phone-code-error">
          {state.error}
        </p>
      )}
      <button type="submit" className={`${primaryButtonClass} w-full justify-center`} disabled={pending} aria-busy={pending} data-testid="phone-code-submit">
        {pending ? "Checking…" : "Go"}
      </button>
    </form>
  );
}
