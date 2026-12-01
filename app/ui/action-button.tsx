"use client";

import { useActionState } from "react";

type State = { error?: string } | undefined;

const tones = {
  default: "text-slate-700 hover:bg-slate-100",
  primary: "text-indigo-700 hover:bg-indigo-50",
  danger: "text-red-700 hover:bg-red-50",
};

/**
 * A one-click server action (already bound to its arguments) with an
 * optional confirmation and an inline error message.
 */
export function ActionButton({
  action,
  label,
  pendingLabel,
  confirmMessage,
  tone = "default",
}: {
  action: () => Promise<State>;
  label: string;
  pendingLabel: string;
  confirmMessage?: string;
  tone?: keyof typeof tones;
}) {
  const [state, run, pending] = useActionState<State>(action, undefined);

  return (
    <form action={run} className="contents">
      <button
        type="submit"
        disabled={pending}
        onClick={(event) => {
          if (confirmMessage && !window.confirm(confirmMessage)) event.preventDefault();
        }}
        className={`rounded-md px-2 py-1 text-sm font-medium disabled:opacity-60 ${tones[tone]}`}
      >
        {pending ? pendingLabel : label}
      </button>
      {state?.error && (
        <p role="alert" className="basis-full rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
    </form>
  );
}
