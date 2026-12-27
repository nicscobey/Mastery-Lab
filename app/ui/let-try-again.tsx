"use client";

import { reach } from "@/app/ui/reach";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { letStudentTryAgain } from "@/lib/test-live-actions";

// A student locked out by wrong access codes ("Lock after N wrong codes"):
// "Locked out" and "Let them try again", on their row in the live view (the
// live events update it) and on Results (which reloads its data).

export function LetTryAgain({ periodTestId, studentId, name, reload = false }: { periodTestId: string; studentId: string; name: string; reload?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-wrap items-center justify-end gap-2 text-xs" data-testid="code-locked">
      <span className="font-medium text-amber-800">Locked out (wrong codes)</span>
      <button
        type="button"
        className="btn btn-small btn-plain whitespace-nowrap"
        disabled={busy}
        aria-label={`Let ${name} try the access code again`}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await reach(letStudentTryAgain(periodTestId, studentId));
          setBusy(false);
          if (!r.ok) setError(r.error);
          else if (reload) router.refresh();
        }}
      >
        {busy ? "…" : "Let them try again"}
      </button>
      {error && (
        <span role="alert" className="text-red-700">
          {error}
        </span>
      )}
    </span>
  );
}
