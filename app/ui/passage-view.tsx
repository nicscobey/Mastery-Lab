"use client";

import { useId, useState } from "react";
import { QuestionText } from "@/app/ui/question-text";
import { isLongPassage } from "@/lib/passages";

/**
 * A shared passage (K5) above its questions: set apart in a soft box, wide
 * tables scroll sideways inside it. A long one folds (practice) with a button
 * to show it all; on paper it is printed whole.
 */
export function PassageView({
  html,
  fold = false,
  print = false,
  className = "",
}: {
  html: string;
  /** Fold a long passage to a few lines, with "Show the whole passage". */
  fold?: boolean;
  print?: boolean;
  className?: string;
}) {
  const id = useId();
  const long = fold && !print && isLongPassage(html);
  const [open, setOpen] = useState(false);
  const folded = long && !open;
  return (
    <section
      aria-label="Passage"
      data-testid="passage"
      className={
        print
          ? `border-l-4 border-slate-300 pl-4 ${className}`
          : `rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 ${className}`
      }
    >
      <div
        id={`${id}-body`}
        className={`overflow-x-auto ${folded ? "relative max-h-48 overflow-y-hidden" : ""}`}
      >
        <QuestionText text="" html={html} print={print} label="Picture in the passage" />
        {folded && <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-slate-50" />}
      </div>
      {long && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={() => setOpen((o) => !o)}
          className="mt-2 text-sm font-medium text-brand-700 hover:underline"
        >
          {open ? "Show less of the passage" : "Show the whole passage"}
        </button>
      )}
    </section>
  );
}
