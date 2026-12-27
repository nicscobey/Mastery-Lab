"use client";

import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { forgetFinishedTours } from "@/app/ui/guided-tour";
import { resetTutorials } from "@/lib/tutorial-actions";

export function ReplayTutorialsButton() {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  function replay() {
    setMessage(null);
    startTransition(async () => {
      const r = await resetTutorials();
      if (r.error) {
        setMessage(r.error);
        return;
      }
      forgetFinishedTours();
      setMessage("Done. The tutorials will show again on the dashboard and the next time you practice.");
    });
  }

  return (
    <div>
      <button type="button" onClick={replay} disabled={pending} aria-busy={pending} className={secondaryButtonClass} data-testid="replay-tutorials">
        {pending ? "Resetting…" : "Show tutorials again"}
      </button>
      {message && (
        <p className="mt-2 text-sm text-slate-600" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
