"use client";

import { useActionState } from "react";
import { confirmSubmit } from "@/app/ui/confirm";

type State = { error?: string } | undefined;

const tones = {
  default: "btn-plain",
  primary: "btn-main",
  danger: "btn-remove",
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
        disabled={pending} aria-busy={pending}
        aria-busy={pending}
        onClick={confirmMessage ? confirmSubmit({ message: confirmMessage, action: label, danger: tone === "danger" || undefined }) : undefined}
        className={`btn btn-small ${tones[tone]}`}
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
