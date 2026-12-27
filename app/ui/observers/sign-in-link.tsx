"use client";

import { useState } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { useTransition } from "@/app/ui/use-transition";
import { PasswordField } from "@/app/ui/password-field";
import { chooseNewPassword, openSignInLink, skipNewPassword } from "@/lib/join-actions";

/** Asks before using the office's link up: an email program that opens it to look must not. */
export function UseSignInLink({ token, name }: { token: string; name: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}
      <button
        type="button"
        className="btn btn-main w-full"
        disabled={pending}
        aria-busy={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await openSignInLink(token);
            if (r?.error) setError(r.error);
          })
        }
      >
        {pending ? "Signing in…" : `Sign in as ${name}`}
      </button>
    </>
  );
}

export function NewPassword() {
  const [state, action, pending] = useActionState(chooseNewPassword, {});
  const [skipping, start] = useTransition();
  return (
    <form action={action} className="space-y-4" noValidate data-testid="new-password">
      <PasswordField label="New password" error={pending ? undefined : state.error} />
      <button type="submit" className="btn btn-main w-full" disabled={pending} aria-busy={pending}>
        {pending ? "Saving…" : "Save and continue"}
      </button>
      <button type="button" className="btn btn-plain w-full" disabled={skipping} onClick={() => start(() => skipNewPassword())}>
        Skip for now
      </button>
    </form>
  );
}
