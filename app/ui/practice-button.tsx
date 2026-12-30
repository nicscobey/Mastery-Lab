"use client";

import { useActionState } from "@/app/ui/use-action-state";
import { SomeoneElse } from "@/app/ui/someone-else";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { startPractice } from "@/lib/practice-actions";

/** Starts (or resumes) practice for an assignment and opens it. */
export function PracticeButton({ me, assignmentId, resume }: { /** Whose page this is. */ me: string; assignmentId: string; resume: boolean }) {
  const [state, action, pending] = useActionState<{ error?: string; someoneElse?: boolean } | undefined>(
    startPractice.bind(null, assignmentId, me),
    undefined,
  );
  return (
    <form action={action} className="space-y-2">
      <button type="submit" disabled={pending} aria-busy={pending} className={primaryButtonClass}>
        {pending ? "Opening…" : resume ? "Continue practice" : "Start practice"}
      </button>
      {state?.someoneElse && !pending && <SomeoneElse so="practice didn’t start" then={`press ${resume ? "Continue" : "Start"} practice`} mine="practice" />}
      {state?.error && !state.someoneElse && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
    </form>
  );
}
