"use client";

import { useId } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { redeemInvite } from "@/lib/auth-actions";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";

export function InviteForm() {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return <InviteFormFields key={generation} onSubmit={markSubmitted} />;
}

function InviteFormFields({ onSubmit }: { onSubmit: () => void }) {
  const id = useId();
  const [state, action, pending] = useActionState(redeemInvite, undefined);

  return (
    <form action={action} onSubmit={onSubmit} className="space-y-4">
      <div>
        <label htmlFor={`${id}-code`} className="block text-sm font-medium text-slate-700">
          Invitation code
        </label>
        <input
          id={`${id}-code`}
          name="code"
          type="text"
          autoComplete="off"
          spellCheck={false}
          required
          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-brand-500 focus:outline-2 focus:outline-brand-500/30"
        />
      </div>
      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending} aria-busy={pending}
        className="btn btn-main"
      >
        {pending ? "Checking…" : "Redeem invitation"}
      </button>
    </form>
  );
}
