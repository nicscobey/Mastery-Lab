"use client";

import { useState } from "react";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { completeTutorial } from "@/lib/tutorial-actions";
import type { TutorialKey } from "@/lib/tutorials";

// A tip shown once per teacher (docs/one-page-builder-design.md §3.3): "Got
// it" records it like a finished guided tour (user_tutorials), so "Show the
// tutorials again" in Profile brings it back too. The page passes `show`
// from getCompletedTutorials().

export function OneTimeTip({ tipKey, show, children }: { tipKey: TutorialKey; show: boolean; children: React.ReactNode }) {
  const [closed, setClosed] = useState(false);
  if (!show || closed) return null;
  return (
    <aside
      aria-label="Tip"
      data-testid="one-time-tip"
      className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900"
    >
      <p className="min-w-0 flex-1">{children}</p>
      <button
        type="button"
        className={secondaryButtonClass}
        onClick={() => {
          setClosed(true);
          void completeTutorial(tipKey);
        }}
      >
        Got it
      </button>
    </aside>
  );
}
