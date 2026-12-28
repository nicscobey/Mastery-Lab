"use client";

import Link from "next/link";
import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { askConfirm } from "@/app/ui/confirm";
import { smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { Message } from "@/app/ui/message";
import { copiedText, type LastCopy } from "@/lib/class-copy";
import { putAwayCopyNote, undoCopy } from "@/lib/class-copy-actions";
import { copyInPath, courseImportPath, libraryPath } from "@/lib/paths";
import { formatSchoolYear } from "@/lib/school-year";

/** An empty class: the ways to fill it. "+ New unit" is the board's own button. */
export function EmptyClass({ courseId, tab, canCopy, onNewUnit }: { courseId: string; tab: "units" | "materials"; /** The teacher has another class with something in it. */ canCopy: boolean; onNewUnit: () => void }) {
  const rows = [
    ...(canCopy
      ? [{ title: "Copy in a past class", says: "Brings its units, questions, dates and settings. No students or scores.", go: <Link href={copyInPath(courseId)} className={smallPrimaryButtonClass}>Copy in a past class</Link> }]
      : []),
    { title: "Bring in a course from Canvas", says: "Uses the file you save from Canvas.", go: <Link href={courseImportPath(courseId)} className={smallSecondaryButtonClass}>Choose a Canvas file</Link> },
    { title: "Look in the library", says: "Lessons and labs from STEMwise.", go: <Link href={libraryPath({ courseId, unit: null, from: tab })} className={smallSecondaryButtonClass}>Open the library</Link> },
    { title: "Start from scratch", says: "Make your first unit.", go: <button type="button" className={smallSecondaryButtonClass} onClick={onNewUnit}>+ New unit</button> },
  ];
  return (
    <div data-testid="empty-class">
      <section className="panel overflow-hidden">
        <header className="bar px-4 py-2">
          <h2 className="text-lg font-bold">This class is empty. How do you want to fill it?</h2>
        </header>
        <ul className="divide-y divide-slate-300 text-sm">
          {rows.map((r) => (
            <li key={r.title} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
              <div>
                <h3 className="text-base font-bold text-navy">{r.title}</h3>
                <p>{r.says}</p>
              </div>
              {r.go}
            </li>
          ))}
        </ul>
      </section>
      <p className="mt-3 text-sm">
        You can do any of these later too, from <b>+ New</b> on this page.
      </p>
    </div>
  );
}

/** After copying: what came, checking the dates, and taking it back. */
export function CopiedNote({ courseId, copy, inWeeks }: { courseId: string; copy: LastCopy; /** Already listed week by week. */ inWeeks: boolean }) {
  const ready = useInBrowser();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <Message kind="good" testId="copied-note">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
        <p className="min-w-0 flex-1 basis-72">
          <b>
            Copied from {copy.from}, {formatSchoolYear(copy.schoolYear)}.
          </b>{" "}
          {copiedText(copy)}
        </p>
        <div className="flex flex-wrap gap-2">
          {copy.dated > 0 && !inWeeks && (
            <a href={`/classes/${courseId}/units?view=week`} className={smallPrimaryButtonClass}>
              Check the dates
            </a>
          )}
          <button
            type="button"
            className={smallSecondaryButtonClass}
            disabled={!ready || busy}
            onClick={async () => {
              if (await askConfirm({ message: "Undo the copy? Everything it brought in goes away. The class it came from doesn’t change.", action: "Undo the copy" })) start(async () => setError((await undoCopy(copy.id)).error ?? null));
            }}
          >
            {busy ? "Undoing…" : "Undo the copy"}
          </button>
          <button type="button" className={smallSecondaryButtonClass} disabled={!ready || busy} onClick={() => start(async () => setError((await putAwayCopyNote(copy.id)).error ?? null))}>
            Dismiss
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </Message>
  );
}
