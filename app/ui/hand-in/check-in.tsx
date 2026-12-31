"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { askConfirm } from "@/app/ui/confirm";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { num } from "@/lib/grader";
import { checkInPapers } from "@/lib/hand-in-actions";
import type { PaperState } from "@/lib/submit-by";

// "Check in papers" (docs/how-submitted-design.md): a tick for each paper the
// teacher has. Every tick saves by itself. Only the teacher says a paper is
// missing, with "Mark the others missing" once it's past due.

export type CheckInStudent = {
  id: string;
  name: string;
  group: string | null;
  /** Handed in online, so there's no paper to wait for. */
  online: boolean;
  excused: boolean;
  paper: PaperState;
  score: number | null;
  outOf: number;
  /** Its due time has passed, or it has none. */
  due: boolean;
};

export function CheckIn({
  courseId,
  handInId,
  assignmentId,
  periods,
  dueAt,
  students,
  scoresHref,
  backHref,
}: {
  courseId: string;
  handInId: string;
  assignmentId: string;
  periods: { id: string; label: string; href: string }[];
  dueAt: string | null;
  students: CheckInStudent[];
  scoresHref: string;
  backHref: string;
}) {
  // What was changed here, over what the page came with.
  const [edits, setEdits] = useState<Record<string, PaperState>>({});
  const unsent = useRef(new Map<string, PaperState>());
  const save = useAutosave<true>(async () => {
    const sent = [...unsent.current];
    if (sent.length === 0) return;
    const r = await checkInPapers(courseId, handInId, assignmentId, sent.map(([studentId, p]) => ({ studentId, got: p === null ? null : p === "in" })));
    const settled = !r.error || r.retry === false;
    if (settled) for (const [id, p] of sent) if (unsent.current.get(id) === p) unsent.current.delete(id);
    // Refused: the ticks go back to what's saved.
    if (r.error && r.retry === false) setEdits((e) => Object.fromEntries(Object.entries(e).filter(([id, p]) => !sent.some(([s, was]) => s === id && was === p))));
    return r;
  });

  const paperOf = (s: CheckInStudent): PaperState => (s.id in edits ? edits[s.id] : s.paper);
  // Nothing to tick: excused, in online already, or a typed score says it's in.
  const scored = (s: CheckInStudent) => s.paper === "in" && s.score !== null && s.score > 0;
  const fixed = (s: CheckInStudent) => s.excused || s.online || scored(s);
  const open = students.filter((s) => !fixed(s));
  const waiting = open.filter((s) => paperOf(s) === null);
  const inCount = students.filter((s) => !s.excused && (s.online || paperOf(s) === "in")).length;
  const total = students.filter((s) => !s.excused).length;
  const lateOnes = waiting.filter((s) => s.due);

  const set = (list: CheckInStudent[], to: PaperState) => {
    if (list.length === 0) return;
    for (const s of list) unsent.current.set(s.id, to);
    setEdits((e) => ({ ...e, ...Object.fromEntries(list.map((s) => [s.id, to])) }));
    save.saveNow(true);
  };
  /** One paper is enough for a group: its tick is everyone's in it. */
  const together = (s: CheckInStudent) => (s.group ? open.filter((o) => o.group === s.group) : [s]);
  const allIn = open.length > 0 && open.every((s) => paperOf(s) === "in");
  const someIn = open.some((s) => paperOf(s) === "in");

  return (
    <div className="space-y-4" data-testid="check-in">
      {periods.length > 1 && (
        <nav aria-label="Period" className="flex flex-wrap gap-2">
          {periods.map((p) => (
            <Link key={p.id} href={p.href} aria-current={p.id === assignmentId ? "page" : undefined} className={p.id === assignmentId ? primaryButtonClass : secondaryButtonClass}>
              {p.label}
            </Link>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-800">
        <p role="status" data-testid="check-in-count">
          <strong>
            {inCount} of {total}
          </strong>{" "}
          in
        </p>
        <p>{dueAt ? <>Due <LocalTime value={dueAt} /></> : "No due date"}</p>
        <SavedCheck state={save.state} error={save.error} />
      </div>
      <p className="text-sm text-slate-700">Tick each paper you have. Nobody counts as missing until you say so.</p>
      {students.length === 0 ? (
        <p className="text-sm text-slate-700">No students yet, or it hasn&rsquo;t opened.</p>
      ) : (
        <div className="panel overflow-hidden">
          {open.length > 0 && (
            <label className="bar flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2 font-bold">
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-brand-600"
                checked={allIn}
                ref={(el) => {
                  if (el) el.indeterminate = someIn && !allIn;
                }}
                onChange={() => (allIn ? set(open, null) : set(open.filter((s) => paperOf(s) !== "in"), "in"))}
                data-testid="check-in-everyone"
              />
              Everyone
            </label>
          )}
          <ul className="divide-y divide-slate-200">
            {students.map((s) => {
              const paper = paperOf(s);
              const word = s.excused ? "Excused" : s.online ? "Handed in online" : scored(s) ? `Scored ${num(s.score!)} / ${num(s.outOf)}` : paper === "missing" ? "Missing" : null;
              const isFixed = fixed(s);
              return (
                <li key={s.id} className="flex items-center gap-3 px-4" data-testid="check-in-row" data-paper={paper ?? "none"}>
                  <label className={`flex min-h-11 min-w-0 flex-1 items-center gap-3 py-2 ${isFixed ? "" : "cursor-pointer"}`}>
                    <input
                      type="checkbox"
                      className="size-5 shrink-0 accent-brand-600"
                      checked={!s.excused && (s.online || paper === "in")}
                      disabled={isFixed}
                      onChange={() => set(together(s), paper === "in" ? null : "in")}
                    />
                    <span className="min-w-0 text-slate-900">
                      {s.name}
                      {s.group && <span className="block text-xs text-slate-600">{s.group}</span>}
                    </span>
                  </label>
                  {word && <span className={`shrink-0 text-sm ${paper === "missing" && !isFixed ? "font-medium text-red-700" : "text-slate-700"}`}>{word}</span>}
                  {paper === "missing" && !isFixed && (
                    <button type="button" className="shrink-0 text-sm font-medium text-brand-700 hover:underline" onClick={() => set(together(s), null)} aria-label={`${s.name} isn’t missing`} data-testid="not-missing">
                      Undo
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {waiting.length > 0 && (
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={lateOnes.length === 0}
            onClick={async () => {
              const n = lateOnes.length;
              if (await askConfirm({ message: `Mark ${n === 1 ? lateOnes[0].name : `${n} students`} missing? ${n === 1 ? "They see" : "Each sees"} it as Missing, and your class’s rule for missing work applies. You can still check the paper in later.`, action: "Mark missing" })) set(lateOnes, "missing");
            }}
            data-testid="mark-missing"
          >
            Mark the others missing
          </button>
        )}
        <Link href={scoresHref} className={secondaryButtonClass} data-testid="check-in-scores">
          Type scores
        </Link>
        <Link href={backHref} className="text-sm font-medium text-brand-700 hover:underline">
          See results
        </Link>
      </div>
      {waiting.length > 0 && lateOnes.length === 0 && <p className="text-sm text-slate-600">You can mark papers missing once they&rsquo;re past due.</p>}
    </div>
  );
}
