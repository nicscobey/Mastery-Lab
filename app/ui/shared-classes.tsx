"use client";

import Link from "next/link";
import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { Card } from "@/app/ui/card";
import { LeaveClass } from "@/app/ui/class-teachers";
import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { MessageIcon } from "@/app/ui/message";
import { StatusBadge } from "@/app/ui/student-class-list";
import { lastDayText, periodsPhrase, roleNames, type SharedClass } from "@/lib/class-staff";
import { dismissClassNotice, setClassWorkOnHome } from "@/lib/class-staff-actions";
import { periodsSentence } from "@/lib/class-units";
import { classPath } from "@/lib/paths";

// My Classes: the classes another teacher shares with me (docs/co-teachers-design.md §3).

const roleWords = { main: "the main teacher", co_teacher: "a co-teacher", helper: "a helper" } as const;

/** "Ms. Rivera added you to Honors Chemistry", until it's opened or dismissed. */
export function AddedNotice({ course: c }: { course: SharedClass }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="message message-info mt-6 flex-wrap items-center" data-testid="added-notice">
      <MessageIcon kind="info" />
      <p className="min-w-0 flex-[1_1_260px]">
        <span className="font-semibold">
          {c.addedBy} added you to {c.name}
        </span>{" "}
        as {roleWords[c.role]} for {periodsPhrase(c.allPeriods, c.periods.map((p) => p.label))}
        {c.lastDay && `, until ${lastDayText(c.lastDay)}`}.
        {error && (
          <span role="alert" className="block font-semibold text-red-800">
            {error}
          </span>
        )}
      </p>
      <Link href={classPath(c.id)} className={smallSecondaryButtonClass} onClick={() => void dismissClassNotice(c.id)}>
        Open the class
      </Link>
      <button
        type="button"
        className={smallSecondaryButtonClass}
        disabled={busy}
        aria-label={`Dismiss the note about ${c.name}`}
        onClick={() => start(async () => setError((await dismissClassNotice(c.id)).error ?? null))}
      >
        Dismiss
      </button>
    </div>
  );
}

export function SharedClassCard({ course: c }: { course: SharedClass }) {
  const [leaving, setLeaving] = useState(false);
  const [onHome, setOnHome] = useState(c.workOnHome);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const open = c.periods.filter((p) => !p.archived);
  const students = open.reduce((n, p) => n + p.students, 0);
  const toggle = (on: boolean) => {
    setOnHome(on);
    start(async () => {
      const r = await setClassWorkOnHome(c.id, on);
      setError(r.error ?? null);
      if (r.error) setOnHome(!on);
    });
  };
  return (
    <Card
      title={c.name}
      count={c.archived ? <StatusBadge tone="slate">Archived</StatusBadge> : undefined}
      action={
        <div className="flex gap-2">
          {c.role !== "main" && (
            <button type="button" className={smallSecondaryButtonClass} aria-label={`Leave ${c.name}`} onClick={() => setLeaving(true)}>
              Leave
            </button>
          )}
          <Link href={classPath(c.id)} className={smallSecondaryButtonClass} aria-label={`Open ${c.name}`}>
            Open
          </Link>
        </div>
      }
    >
      <div className="space-y-2 px-4 py-3 text-sm" data-testid="shared-class">
        <p>
          {[
            c.role === "main" ? roleNames.main : `${roleNames[c.role]} with ${c.main}`,
            periodsSentence(open.map((p) => p.label)),
            `${students} ${students === 1 ? "student" : "students"}`,
            c.lastDay && `Until ${lastDayText(c.lastDay)}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {!c.archived && (
          <label className="flex min-h-8 items-start gap-2.5">
            <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={onHome} onChange={(e) => toggle(e.target.checked)} />
            <span>
              Show this class&rsquo;s work to grade on my Home
              {c.role !== "main" && <span className="block text-slate-600">Turn it off if {c.main} does the grading.</span>}
            </span>
          </label>
        )}
        {error && (
          <p role="alert" className="font-semibold text-red-800">
            {error}
          </p>
        )}
      </div>
      {leaving && <LeaveClass courseId={c.id} className={c.name} main={c.main} onClose={() => setLeaving(false)} />}
    </Card>
  );
}
