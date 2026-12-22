"use client";

import Link from "next/link";
import { useState } from "react";
import { primaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime, useInBrowser } from "@/app/ui/local-time";
import { studentPath } from "@/lib/paths";
import { leftText, savedText, type Closing } from "@/lib/semester-close";
import { askToUpdate, markReady, undoReady } from "@/lib/semester-close-actions";
import { termName } from "@/lib/semesters";

// On a class's Grades page once a semester has ended
// (docs/letter-grades-semesters-design.md, step 5): "My grades are ready",
// waiting for the admin, or closed, with the grades that would be different now.

const SHOWN = 8;

export function SemesterClosing({ courseId, closing: c }: { courseId: string; closing: Closing }) {
  const ready = useInBrowser();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const run = async (what: string, action: () => Promise<{ error?: string }>) => {
    setBusy(what);
    const r = await action();
    setBusy(null);
    setError(r.error ?? null);
  };
  const name = termName(c.term);
  const n = c.changed.length;
  return (
    <section aria-label={name} className="space-y-3 rounded-xl border border-slate-300 bg-white px-5 py-4 text-sm text-slate-800" data-testid="semester-closing">
      {c.closedAt ? (
        <p>
          <span className="font-semibold text-slate-900">{name} is closed.</span> These are the grades saved then (<LocalTime value={c.closedAt} dateOnly />). Work graded since doesn’t change them.
        </p>
      ) : c.readyAt ? (
        <>
          <p>
            <span className="font-semibold text-slate-900">You said your {name} grades are ready.</span> They were saved <LocalTime value={c.readyAt} />. An admin closes the semester next.
          </p>
          {n > 0 && <p data-testid="changed-since">{n === 1 ? "1 grade has changed" : `${n} grades have changed`} since you saved them.</p>}
          <div className="flex flex-wrap gap-3">
            {n > 0 && (
              <button type="button" className={primaryButtonClass} disabled={!ready || busy !== null} onClick={() => run("ready", () => markReady(courseId, c.term))}>
                {busy === "ready" ? "Saving…" : "Save the new grades"}
              </button>
            )}
            <button type="button" className={smallSecondaryButtonClass} disabled={!ready || busy !== null} onClick={() => run("undo", () => undoReady(courseId, c.term))}>
              {busy === "undo" ? "Saving…" : "Not ready after all"}
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            <span className="font-semibold text-slate-900">{name} has ended.</span> {leftText(c.toGrade, c.unshared) ?? "Everything handed in is graded and shared"}. When you’re finished, tell your admin. It
            saves every student’s grade as it is now, scores you haven’t shared included.
          </p>
          <button type="button" className={primaryButtonClass} disabled={!ready || busy !== null} onClick={() => run("ready", () => markReady(courseId, c.term))}>
            {busy === "ready" ? "Saving…" : "My grades are ready"}
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {c.closedAt && n > 0 && (
        <div className="border-t border-slate-200 pt-3">
          <h2 className="font-semibold text-slate-900">Would be different now</h2>
          <ul className="mt-1 divide-y divide-slate-100" data-testid="would-be">
            {(all ? c.changed : c.changed.slice(0, SHOWN)).map((x) => (
              <li key={x.studentId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                <span className="min-w-0">
                  <Link href={studentPath(courseId, x.studentId, { semester: c.term })} className="font-medium text-brand-700 hover:text-brand-800">
                    {x.name}
                  </Link>
                  : closed with {savedText(x.saved)}, would now be <span className="font-semibold">{savedText(x.now)}</span>
                  {x.asked === "declined" && <span className="block text-slate-600">The admin kept the closed grade.</span>}
                </span>
                {x.asked === "waiting" ? (
                  <span className="text-slate-600">Asked. Waiting for an admin.</span>
                ) : (
                  <button type="button" className={smallSecondaryButtonClass} disabled={!ready || busy !== null} onClick={() => run(x.studentId, () => askToUpdate(courseId, c.term, x.studentId))} aria-label={`Ask to update ${x.name}’s grade`}>
                    {busy === x.studentId ? "Asking…" : x.asked === "declined" ? "Ask again" : "Ask to update"}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!all && n > SHOWN && (
            <button type="button" className={`${smallSecondaryButtonClass} mt-2`} onClick={() => setAll(true)}>
              Show all {n}
            </button>
          )}
        </div>
      )}
      {c.left.length > 0 && (
        <p className="border-t border-slate-200 pt-3" data-testid="left-class">
          <span className="font-medium text-slate-900">Left the class:</span> {c.left.map((x) => `${x.name} ${savedText(x.saved)}`).join(" · ")}
        </p>
      )}
    </section>
  );
}
