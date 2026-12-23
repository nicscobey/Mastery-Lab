"use client";

import { useState } from "react";
import { Card } from "@/app/ui/card";
import { primaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { leftText, savedText, type AdminClosing } from "@/lib/semester-close";
import { closeSemester, decideUpdate, reopenSemester } from "@/lib/semester-close-actions";
import { CLOSABLE, termName, type Term } from "@/lib/semesters";

// Admin › Close a semester (docs/letter-grades-semesters-design.md, step 5):
// which classes are ready, as counts, and the closed grades teachers ask to
// update. Nothing shows until a semester has ended.

export function AdminClosingSection({ closing }: { closing: AdminClosing }) {
  const ended = CLOSABLE.filter((t) => closing.classes.some((c) => c.term === t));
  if (ended.length === 0) return null;
  return (
    <>
      {ended.map((t) => (
        <TermCard key={t} term={t} closing={closing} />
      ))}
    </>
  );
}

function TermCard({ term, closing }: { term: Term; closing: AdminClosing }) {
  const ready = useInBrowser();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Reopening asks first: the teacher has to say their grades are ready again.
  const [asking, setAsking] = useState<string | null>(null);
  const run = async (what: string, action: () => Promise<{ error?: string }>) => {
    setBusy(what);
    const r = await action();
    setBusy(null);
    setAsking(null);
    setError(r.error ?? null);
  };
  const name = termName(term);
  const classes = closing.classes.filter((c) => c.term === term);
  const requests = closing.requests.filter((r) => r.term === term);
  const closed = classes.filter((c) => c.closedAt);
  const open = classes.filter((c) => !c.closedAt);
  const isReady = open.filter((c) => c.readyAt);
  const off = !ready || busy !== null;
  const reopen = (key: string, courseId: string | null, label: string) =>
    asking === key ? (
      <span className="flex flex-wrap items-center gap-2">
        <span className="text-slate-700">{courseId ? "Its teacher will need" : "Every teacher will need"} to mark their grades ready again.</span>
        <button type="button" className={smallSecondaryButtonClass} disabled={off} onClick={() => run(key, () => reopenSemester(courseId, term))}>
          {busy === key ? "Reopening…" : "Yes, reopen"}
        </button>
        <button type="button" className={smallSecondaryButtonClass} disabled={off} onClick={() => setAsking(null)}>
          Keep it closed
        </button>
      </span>
    ) : (
      <button type="button" className={smallSecondaryButtonClass} disabled={off} onClick={() => setAsking(key)}>
        {label}
      </button>
    );
  return (
    <Card
      title={open.length === 0 ? `${name} is closed` : `${name} has ended`}
      description={
        open.length === 0
          ? "Every class’s grades are saved. Work graded later doesn’t change them."
          : `${isReady.length} of ${open.length} open ${open.length === 1 ? "class is" : "classes are"} ready to close.`
      }
    >
      <div className="space-y-4 px-5 py-4 text-sm" data-testid={`closing-${term}`}>
        {isReady.length > 0 && (
          <button type="button" className={primaryButtonClass} disabled={off} onClick={() => run("all", () => closeSemester(null, term))}>
            {busy === "all" ? "Closing…" : `Close ${isReady.length} ready ${isReady.length === 1 ? "class" : "classes"}`}
          </button>
        )}
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        {requests.length > 0 && (
          <section aria-label={`${name} grades to update`}>
            <h3 className="font-semibold text-slate-900">Teachers ask to update</h3>
            <ul className="mt-1 divide-y divide-slate-100">
              {requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2" data-testid="update-request">
                  <span className="min-w-0">
                    <span className="font-medium text-slate-900">{r.student}</span>
                    <span className="text-slate-600">
                      {" "}
                      · {r.className} · {r.teacher}
                    </span>
                    <span className="block">
                      From {savedText(r.before)} to <span className="font-semibold">{savedText(r.now)}</span>
                    </span>
                  </span>
                  <span className="flex gap-2">
                    <button type="button" className={smallSecondaryButtonClass} disabled={off} onClick={() => run(r.id, () => decideUpdate(r.id, true))}>
                      Update the grade
                    </button>
                    <button type="button" className={smallSecondaryButtonClass} disabled={off} onClick={() => run(r.id, () => decideUpdate(r.id, false))}>
                      Keep the closed one
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <ul className="divide-y divide-slate-100">
          {classes.map((c) => (
            <li key={c.courseId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2" data-testid="closing-class">
              <span className="min-w-0 wrap-anywhere">
                <span className="font-medium text-slate-900">{c.name}</span>
                <span className="text-slate-600"> · {c.teacher}</span>
                <span className="block text-slate-700">{c.closedAt ? "Closed" : c.readyAt ? "Ready to close" : `Not ready: ${leftText(c.toGrade, c.unshared) ?? "everything is graded and shared, but the teacher hasn’t said so"}`}</span>
              </span>
              {c.closedAt ? (
                reopen(c.courseId, c.courseId, "Reopen")
              ) : (
                c.readyAt && (
                  <button type="button" className={smallSecondaryButtonClass} disabled={off} onClick={() => run(c.courseId, () => closeSemester(c.courseId, term))} aria-label={`Close ${name} for ${c.name}`}>
                    {busy === c.courseId ? "Closing…" : "Close"}
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
        {closed.length > 1 && reopen("every", null, `Reopen ${name} for all ${closed.length} closed classes`)}
      </div>
    </Card>
  );
}
