"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { askConfirm } from "@/app/ui/confirm";
import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { askStudentView } from "@/app/ui/student-view-link";

export function ResetAndEdit({ periodIds, where }: { periodIds: string[]; where: string }) {
  const router = useRouter();
  const [clearing, setClearing] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const busy = clearing || refreshing;

  async function reset() {
    const yes = await askConfirm({
      message: `Reset the Test student in ${where}? Everything it has done there is cleared, in every item, not only this one. Your students' work isn't touched. This can't be undone.`,
      action: "Reset and edit",
      danger: true,
    });
    if (!yes) return;
    setError(null);
    setClearing(true);
    const done = await askStudentView<{ ok: true }>({ do: "reset", periodIds }, "Nothing was cleared. Try again.");
    setClearing(false);
    if ("error" in done) setError(done.error);
    else startRefresh(() => router.refresh());
  }

  return (
    <span className="flex flex-wrap items-center gap-2">
      <button type="button" className={smallSecondaryButtonClass} disabled={busy} aria-busy={busy} onClick={() => void reset()}>
        {busy ? "Resetting…" : "Reset the Test student and edit"}
      </button>
      {error && (
        <span role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </span>
      )}
    </span>
  );
}
