"use client";

import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { askConfirm } from "@/app/ui/confirm";
import { reopenClosedClass } from "@/lib/school-years-actions";

/** One class of a closed year: opens it again. Closing the year again (School years) closes it. `settled`: the list it's in isn't about to change. */
export function ReopenClass({ courseId, name, closed, settled }: { courseId: string; name: string; closed: boolean; settled: boolean }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!closed) return <b className="text-[#573a00]">Open again</b>;
  return (
    <>
      <button
        type="button"
        className="font-semibold text-navy underline disabled:opacity-60"
        disabled={!settled || busy}
        aria-label={`Reopen ${name}`}
        onClick={async () => {
          if (await askConfirm({ message: `Reopen ${name}? Its teacher can change it again, and students can hand in what’s still open. The rest of the year stays closed.`, action: "Reopen class" })) {
            start(async () => setError((await reopenClosedClass(courseId)).error ?? null));
          }
        }}
      >
        {busy ? "Reopening…" : "Reopen"}
      </button>
      {error && (
        <span role="alert" className="text-red-700">
          {error}
        </span>
      )}
    </>
  );
}
