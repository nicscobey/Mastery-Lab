"use client";

import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { Card } from "@/app/ui/card";
import { HelpKindIcon } from "@/app/ui/help/note-parts";
import { LocalTime, useInBrowser } from "@/app/ui/local-time";
import { Problem } from "@/app/ui/staff/fields";
import { useToast } from "@/app/ui/toast";
import { KIND_WORD } from "@/lib/help";
import { helpFrom, type StaffHelp } from "@/lib/staff";
import { markHelpDone } from "@/lib/staff-actions";

const LOST = "That didn’t save. Check your connection, then try again.";

export function HelpList({ notes }: { notes: StaffHelp[] }) {
  const open = notes.filter((n) => !n.doneAt);
  const done = notes.filter((n) => n.doneAt);
  return (
    <div className="space-y-4">
      <Card title={`To look at (${open.length})`}>
        {open.length === 0 ? <p className="px-4 py-3 text-sm text-slate-600">Nothing waiting. A school’s admin sends things here from their own Problems and ideas.</p> : <Notes notes={open} />}
      </Card>
      {done.length > 0 && (
        <Card title={`Done (${done.length})`}>
          <Notes notes={done} />
        </Card>
      )}
    </div>
  );
}

function Notes({ notes }: { notes: StaffHelp[] }) {
  const ready = useInBrowser();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const mark = (id: string, done: boolean) =>
    start(async () => {
      const r = await markHelpDone(id, done).catch(() => ({ error: LOST }));
      setError(r.error ?? null);
      if (!r.error) toast({ message: done ? "Marked done." : "Back in To look at.", undo: () => markHelpDone(id, !done) });
    });
  return (
    <>
      <ul className="divide-y divide-slate-200 text-sm" data-testid="staff-help">
        {notes.map((n) => (
          <li key={n.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
            <span className="pt-0.5 text-navy">
              <HelpKindIcon kind={n.kind} />
            </span>
            <div className="min-w-0 flex-1 basis-64">
              <p className="font-semibold break-words whitespace-pre-line text-slate-900">{n.body}</p>
              <p className="mt-0.5 text-slate-600">
                {KIND_WORD[n.kind]} · {helpFrom(n)}
              </p>
              <p className="break-words text-slate-600">{[n.page && `Page: ${n.page}`, n.using].filter(Boolean).join(" · ")}</p>
              <p className="text-slate-600">
                Sent on by {n.passedBy ?? "an admin"}, <LocalTime value={n.passedAt} />
              </p>
            </div>
            <button type="button" className="btn btn-small btn-plain" disabled={!ready || pending} onClick={() => mark(n.id, !n.doneAt)}>
              {n.doneAt ? "Not done yet" : "Mark done"}
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <div className="px-4 pb-3 text-sm">
          <Problem>{error}</Problem>
        </div>
      )}
    </>
  );
}
