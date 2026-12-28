"use client";

import { reach } from "@/app/ui/reach";
import Link from "next/link";
import { useState } from "react";
import { DismissButton } from "@/app/ui/home/dismiss";
import { RowList, rowLink } from "@/app/ui/home/panels";
import { MinutesAgo, PostedAt } from "@/app/ui/home/times";
import { reportedBy, type ReportedQuestion } from "@/lib/help";
import { dismissReports } from "@/lib/help-actions";

// "Questions students reported" in Needs attention (docs/help-design.md §4):
// one row for a question, however many students said something about it.

const ids = (q: ReportedQuestion) => q.notes.map((n) => n.id);

export function ReportedRows({ rows }: { rows: ReportedQuestion[] }) {
  return (
    <RowList>
      {rows.map((q) => (
        <Reported key={q.key} q={q} />
      ))}
    </RowList>
  );
}

function Reported({ q }: { q: ReportedQuestion }) {
  const [all, setAll] = useState(false);
  const several = q.notes.length > 1;
  const newest = q.notes[0];
  return (
    <li className="px-4 py-3" data-testid="reported-question">
      <p className="font-semibold text-slate-900">{q.title}</p>
      {q.words && <p className="text-slate-900">{q.words}</p>}
      <p className="text-slate-600">
        {q.students === 1 ? `${newest.student}, ${newest.period}` : reportedBy(q)} · <MinutesAgo at={q.latest} />
      </p>
      {all && several ? (
        <ul className="mt-2 space-y-2 border-l-2 border-itemline pl-3">
          {q.notes.map((n) => (
            <li key={n.id}>
              <p className="break-words whitespace-pre-line text-slate-900">“{n.body}”</p>
              <p className="text-slate-600">
                {n.student}, {n.period} · <PostedAt at={n.at} />
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 break-words whitespace-pre-line text-slate-900">“{newest.body}”</p>
      )}
      <div className="mt-2 flex flex-wrap items-start gap-2">
        <Link href={q.href} className="btn btn-small btn-main">
          Open the question
        </Link>
        {several && (
          <button type="button" className="btn btn-small btn-plain" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Show less" : `See all ${q.notes.length}`}
          </button>
        )}
        <DismissButton
          name={q.title}
          message="Dismissed. It comes back if another student reports it."
          action={async () => {
            const r = await reach(dismissReports(ids(q), true));
            return r.error ? { error: r.error } : { id: q.key };
          }}
          undo={() => dismissReports(ids(q), false)}
        />
      </div>
    </li>
  );
}

export function DismissedReports({ rows }: { rows: ReportedQuestion[] }) {
  return (
    <RowList>
      {rows.map((q) => (
        <li key={q.key} className="flex items-start justify-between gap-3 px-4 py-3" data-testid="dismissed-question">
          <div className="min-w-0">
            <Link href={q.href} className={rowLink}>
              {q.title}
            </Link>
            <span className="block text-slate-600">{reportedBy(q)}</span>
            <p className="mt-0.5 break-words text-slate-900">“{q.notes[0].body}”</p>
          </div>
          <DismissButton
            name={q.title}
            label="Put back"
            message="Put back."
            action={async () => {
              const r = await reach(dismissReports(ids(q), false));
              return r.error ? { error: r.error } : { id: q.key };
            }}
            undo={() => dismissReports(ids(q), true)}
          />
        </li>
      ))}
    </RowList>
  );
}
