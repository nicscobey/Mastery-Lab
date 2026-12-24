"use client";

import { useClassRole } from "@/app/ui/class-role";
import { useEffect, useRef, useState } from "react";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { useOpenWork } from "@/app/ui/open-work";
import { useInBrowser } from "@/app/ui/local-time";
import { askStudentView, goTo, setLeaving } from "@/app/ui/student-view-link";

const NOT_OPEN = "Student view didn't open. Try again.";

/**
 * "See as a student", at the top of every class page: opens the page a
 * student sees for this one, as the period's Test student
 * (docs/student-view-design.md). `off` says why it can't be used yet.
 */
export function SeeAsStudent({ off }: { off?: string }) {
  const { canEdit } = useClassRole();
  const ready = useInBrowser();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const work = useOpenWork();

  async function open() {
    setError(null);
    if (work && !(await work.askToLeave())) return;
    setOpening(true);
    setLeaving(true);
    const { pathname, search } = window.location;
    const opened = await askStudentView<{ to: string }>({ do: "open", path: pathname, search }, NOT_OPEN);
    if ("error" in opened) {
      setLeaving(false);
      setOpening(false);
      setError(opened.error);
      return;
    }
    goTo(opened.to, "Student view is on.");
  }
  // Back to this page with the browser's Back button: as it was before.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) setOpening(false);
    };
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);

  if (!canEdit) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" className={secondaryButtonClass} disabled={!ready || opening || Boolean(off)} onClick={() => void open()} data-testid="see-as-student">
        See as a student
      </button>
      {off && <span className="text-sm text-slate-600">{off}</span>}
      {error && (
        <span role="alert" className="text-sm font-semibold text-slate-900" data-testid="see-as-student-error">
          {error}
        </span>
      )}
      {opening && <Opening />}
    </span>
  );
}

/** The frame, at once; the student's page then loads in it. */
function Opening() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="student-opening" aria-label="Opening student view" onCancel={(e) => e.preventDefault()}>
      <p role="status">Opening student view…</p>
    </dialog>
  );
}
