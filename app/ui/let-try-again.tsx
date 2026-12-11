"use client";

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
        className="rounded-md border border-slate-300 bg-white px-2 py-1 font-medium whitespace-nowrap text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        disabled={busy}
        aria-label={`Let ${name} try the access code again`}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await letStudentTryAgain(periodTestId, studentId);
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
