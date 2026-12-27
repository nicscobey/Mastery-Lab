"use client";

import { askConfirm } from "@/app/ui/confirm";
import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { useInBrowser } from "@/app/ui/local-time";
import { useToast } from "@/app/ui/toast";
import { setWorkExcused } from "@/lib/excuse-actions";

// Excuse one student from one item, or stop (docs/letter-grades-semesters-design.md):
// on the item's results. In the gradebook it's a status, like Late (app/ui/gradebook-grid.tsx).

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
