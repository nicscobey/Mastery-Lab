"use client";

import { askConfirm } from "@/app/ui/confirm";
import { useRef, useState, useTransition } from "react";
import { useInBrowser } from "@/app/ui/local-time";
import { useToast } from "@/app/ui/toast";
import { setWorkExcused } from "@/lib/excuse-actions";

// Excuse one student from one item, or stop (docs/letter-grades-semesters-design.md):
// on the item's results, and in its cell on Grades, where typing EX does it too.

type Work = {
  courseId: string;
  activityId: string;
  studentId: string;
  name: string;
  title: string;
  /** After it's saved or undone, for a page that keeps its own copy (the grader). */
  onDone?: (excused: boolean) => void;
};

function useExcuse({ courseId, activityId, studentId, name, title, onDone }: Work) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const set = (excused: boolean) =>
    start(async () => {
      setError(null);
      let r = await setWorkExcused(courseId, activityId, studentId, excused);
      if (r.inProgress) {
        if (!(await askConfirm({ message: `${name} is partway through ${title}. Excusing it hands in what's done so far. Excuse it?`, action: "Excuse" }))) return;
        r = await setWorkExcused(courseId, activityId, studentId, excused, true);
      }
      if (r.error) return setError(r.error);
      onDone?.(excused);
      toast({
        message: excused ? `${name} is excused from ${title}.` : `${name} isn't excused from ${title} anymore.`,
        undo: async () => {
          const back = await setWorkExcused(courseId, activityId, studentId, !excused);
          if (!back.error && !back.inProgress) onDone?.(!excused);
          return back.inProgress ? { error: `${name} has started ${title} since. Press Excuse to excuse it again.` } : back;
        },
      });
    });
  return { pending, error, set };
}

export function ExcuseButton({ excused, className = "", ...work }: Work & { excused: boolean; className?: string }) {
  const ready = useInBrowser();
  const { pending, error, set } = useExcuse(work);
  return (
    <span className={`inline-flex flex-col items-end ${className}`} data-testid="excuse-work">
      <button
        type="button"
        disabled={!ready || pending}
        aria-label={excused ? `Stop excusing ${work.name} from ${work.title}` : `Excuse ${work.name} from ${work.title}`}
        className="rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap text-brand-700 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600 disabled:opacity-60"
        onClick={() => set(!excused)}
      >
        {pending ? "Saving…" : excused ? "Stop excusing" : "Excuse"}
      </button>
      {error && (
        <span role="alert" className="text-xs text-red-700">
          {error}
        </span>
      )}
    </span>
  );
}

/**
 * A graded cell on Grades. "Excuse" shows when the cell is pointed at or
 * focused, and always on a touch screen; with the cell focused, typing E
 * then X excuses the work, as in Canvas.
 */
export function ExcusableCell({ excused, children, ...work }: Work & { excused: boolean; children: React.ReactNode }) {
  const ready = useInBrowser();
  const { pending, error, set } = useExcuse(work);
  const typedE = useRef(0);
  return (
    <div
      className="group/cell relative"
      onKeyDown={(e) => {
        if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input, select, textarea")) return;
        const key = e.key.toLowerCase();
        if (key === "x" && Date.now() - typedE.current < 2000 && !excused && !pending) {
          e.preventDefault();
          set(true);
        }
        typedE.current = key === "e" ? Date.now() : 0;
      }}
    >
      {children}
      <button
        type="button"
        disabled={!ready || pending}
        aria-label={excused ? `Stop excusing ${work.name} from ${work.title}` : `Excuse ${work.name} from ${work.title}`}
        className={`rounded px-1.5 py-0.5 text-xs font-medium text-brand-700 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600 ${
          excused || pending
            ? "block"
            : "absolute top-1.5 right-0 bg-white opacity-0 group-focus-within/cell:opacity-100 group-hover/cell:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:opacity-100"
        }`}
        onClick={() => set(!excused)}
      >
        {pending ? "Saving…" : excused ? "Stop excusing" : "Excuse"}
      </button>
      {error && (
        <span role="alert" className="block max-w-48 px-1.5 text-xs text-red-700">
          {error}
        </span>
      )}
    </div>
  );
}
