"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { EditorsOnly } from "@/app/ui/class-role";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { useGrid, useGridState } from "@/app/ui/gradebook-grid";
import { KindTag } from "@/app/ui/kind-tag";
import { AcceptLateWork } from "@/app/ui/lab-assignment-forms";
import { LocalTime } from "@/app/ui/local-time";
import { CloseIcon } from "@/app/ui/pop-up";
import { RichContent } from "@/app/ui/rich-content";
import { useToast } from "@/app/ui/toast";
import { withTakeAway } from "@/app/ui/who";
import { cellGrade } from "@/lib/class-grade";
import { canEnter, cellLook, editText, latePointsFor, lookText, readTyped, STATUS_WORDS, wholeScore, type Status } from "@/lib/grade-entry";
import { gradeDetails } from "@/lib/grade-entry-actions";
import type { At } from "@/lib/grade-grid";
import { percent, scoreText, type GradeCell, type ShownAs } from "@/lib/grades";
import { markOf, noScore } from "@/lib/score-changes";
import { giveWork } from "@/lib/who-actions";
import { shownKind } from "@/lib/lessons/kind";

// The details of one grade, beside the gradebook (a sheet from the bottom on
// phones): the score, the status, a note to the student, their work, and what
// changed (docs/gradebook-typing-design.md).

const FullEditor = dynamic(() => import("@/app/ui/editor/full-editor").then((m) => m.FullEditor), {
  ssr: false,
  loading: () => <p className="text-sm text-slate-600">Loading…</p>,
});

const ARROWS = { up: "M5 15l7-7 7 7", down: "M5 9l7 7 7-7", left: "M15 5l-7 7 7 7", right: "M9 5l7 7-7 7" };

export function GradePanel({ at, onClose }: { at: At; onClose: () => void }) {
  const grid = useGrid();
  const cell = useGridState((g) => g.cell(at.row, at.column));
  const status = useGridState((g) => g.status);
  const row = grid.row(at.row);
  const column = grid.column(at.column);
  const id = useId();
  const box = useRef<HTMLElement>(null);
  if (!row || !column) return null;
  const { r, c } = grid.place(at);
  const show = grid.show(column, cell);
  const first = row.name.split(" ")[0];
  const href = row.hrefs[c] ?? null;
  const editable = !row.isTest && canEnter(cell);
  const step = (dr: number, dc: number, label: string, arrow: keyof typeof ARROWS) => {
    const nextRow = grid.data.rows[r + dr];
    const nextColumn = grid.data.columns[c + dc];
    const to = nextRow && nextColumn ? { row: nextRow.key, column: nextColumn.id } : null;
    return (
      <button type="button" aria-label={label} title={label} disabled={!to} className="grade-step" onClick={() => to && grid.select(to)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-4.5">
          <path d={ARROWS[arrow]} />
        </svg>
      </button>
    );
  };
  return (
    <aside
      ref={box}
      className="grade-panel"
      aria-labelledby={id}
      data-testid="grade-panel"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) onClose();
      }}
    >
      <div className="grade-panel-top">
        <div>
          <h2 id={id} className="min-w-0 flex-1 text-base font-bold [overflow-wrap:anywhere]">
            {row.name}
            <span className="sr-only">, {column.title}</span>
          </h2>
          {step(-1, 0, "Previous student", "up")}
          {step(1, 0, "Next student", "down")}
          <button type="button" className="grade-step" aria-label="Close details" onClick={onClose}>
            <CloseIcon className="size-4.5" />
          </button>
        </div>
        <div>
          <p className="min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere]">{column.title}</p>
          {step(0, -1, "Previous item", "left")}
          {step(0, 1, "Next item", "right")}
          <span className="w-9" aria-hidden="true" />
        </div>
      </div>
      <div className="grade-panel-body">
        <KindTag kind={shownKind(column)} />
        {!cell ? (
          grid.notGiven(at.row, at.column) ? (
            <NotGiven at={at} assignmentId={grid.notGiven(at.row, at.column)!} first={first} />
          ) : (
            <p className="text-sm text-slate-600">This isn&rsquo;t assigned to {first}&rsquo;s period, or {first} wasn&rsquo;t in it then.</p>
          )
        ) : editable ? (
          <Entering at={at} cell={cell} show={show} first={first} />
        ) : (
          <div className="space-y-2 text-sm">
            <p className="text-base font-bold">{lookText(cellLook(cell, show))}</p>
            <p className="text-slate-600">{row.isTest ? "This is your Test student. It counts nowhere, so there’s no grade to change." : "This isn’t graded, so there’s no grade to change."}</p>
          </div>
        )}
        {cell?.unshared && cell.status !== "excused" && <p className="text-sm text-slate-600">{first} can&rsquo;t see this score yet. It counts in their class grade once you share it.</p>}
        {grid.data.closed && editable && (
          <p className="text-sm text-slate-600">
            {grid.data.closed} is closed. What you change here doesn&rsquo;t change {first}&rsquo;s saved grade unless you press Ask to update above the table.
          </p>
        )}
        {href && (
          <Link href={href} className={`${smallSecondaryButtonClass} self-start`}>
            Open {row.isTest ? "the" : `${first}’s`} work
          </Link>
        )}
        {editable && <NoteAndHistory at={at} show={show} first={first} status={status} />}
        {cell && !row.isTest && (
          <EditorsOnly>
            <TakeAway at={at} cell={cell} first={first} />
          </EditorsOnly>
        )}
      </div>
    </aside>
  );
}

/** Work this student wasn't given: why it doesn't count, and a way to give it to them. */
function NotGiven({ at, assignmentId, first }: { at: At; assignmentId: string; first: string }) {
  const grid = useGrid();
  const { busy, error, change } = useGiving(at, assignmentId);
  return (
    <div className="space-y-3 text-sm" data-testid="not-given">
      <p className="text-base font-bold">Not given</p>
      <p className="text-slate-600">
        {first} wasn&rsquo;t given this, so it doesn&rsquo;t count in {first}&rsquo;s grade.
      </p>
      <EditorsOnly>
        <button type="button" className={smallSecondaryButtonClass} disabled={busy} onClick={() => void change(true, `${grid.row(at.row).name} has it now.`)}>
          {busy ? "Giving it…" : `Give it to ${first}`}
        </button>
      </EditorsOnly>
      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}
    </div>
  );
}

function TakeAway({ at, cell, first }: { at: At; cell: GradeCell; first: string }) {
  const grid = useGrid();
  const { busy, error, change } = useGiving(at, cell.assignmentId);
  return (
    <div className="border-t border-slate-200 pt-3 text-sm">
      <button type="button" className={smallSecondaryButtonClass} disabled={busy} onClick={() => void change(false, `${grid.row(at.row).name} doesn't have it any more.`)}>
        {busy ? "Taking it away…" : `Take it away from ${first}`}
      </button>
      {error && (
        <p role="alert" className="mt-2 font-semibold text-red-800">
          {error}
        </p>
      )}
    </div>
  );
}

/** Gives one item to one student, or takes it away, with Undo. */
function useGiving(at: At, assignmentId: string) {
  const grid = useGrid();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { studentId } = grid.row(at.row);
  const { kind, title } = grid.column(at.column);
  const send = (give: boolean, take: boolean) => giveWork(grid.data.courseId, kind, assignmentId, [studentId], give, take);
  async function change(give: boolean, said: string) {
    setBusy(true);
    setError(null);
    const r = await withTakeAway((take) => send(give, take), title);
    setBusy(false);
    if (r.error) return setError(r.error);
    if (!r.saved) return;
    grid.reload();
    toast({
      message: said,
      undo: () => {
        void send(!give, true).then((back) => {
          if (back.error) toast({ message: back.error });
          grid.reload();
        });
      },
    });
  }
  return { busy, error, change };
}

const STATUSES: Status[] = ["none", "late", "missing", "excused"];

function Entering({ at, cell, show, first }: { at: At; cell: GradeCell; show: ShownAs; first: string }) {
  const grid = useGrid();
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const look = cellLook(cell, show);
  const excused = look.status === "excused";
  const own = cellLook({ ...cell, change: null, changed: null }, show);
  const now = cellGrade(cell);
  const mark = markOf(cell.status, cell.change);
  const whole = wholeScore(cell);
  const { policy } = grid.data;
  const inPoints = show.as === "points" && show.worth > 0;
  const noPolicyLate = look.status === "late" && !cell.policyOn && cell.status === "late";
  const acceptable = noPolicyLate && cell.kind === "lab" && !mark && now === 0;
  const counting = look.status === "late" && whole !== null && now !== null;
  const off = latePointsFor(cell, policy);
  const taken = counting ? Math.max(0, whole - now) : 0;

  const save = () => {
    if (text === null) return;
    const typed = readTyped(text, show);
    if (typed.is === "error") return setProblem(typed.message);
    setText(null);
    grid.pick(at, typed);
  };
  // Moving on to another student saves what's in the box, as clicking away does.
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  useEffect(() => () => latest.current(), []);

  const why =
    look.status === "missing"
      ? noScore(cell.status) && look.pct !== null
        ? `Counts as ${scoreText(look.pct, show)} until there’s a score.`
        : look.pct !== null
          ? `The ${scoreText(look.pct, show)} still counts. Type 0 to give no credit.`
          : null
      : excused
        ? cell.keptPct == null
          ? "Left out of the class grade."
          : `Left out of the class grade. ${first}’s ${scoreText(cell.keptPct, show)} is kept, and comes back if you change this.`
        : look.status === "late" && now === null
          ? "Shows Late. It doesn’t count until there’s a score."
          : noPolicyLate && !mark && now === 0
            ? "Late work counts as 0 in this class: it has no late policy."
            : null;

  return (
    <>
      <div>
        <label htmlFor={`${id}-grade`} className="grade-label">
          Grade
        </label>
        <div className="mt-1 flex items-center gap-2">
          <input
            id={`${id}-grade`}
            className="box-input w-24 px-3 py-2 text-lg font-bold tabular-nums"
            inputMode="decimal"
            autoComplete="off"
            aria-invalid={problem !== null}
            aria-describedby={`${id}-about`}
            value={text ?? (excused ? "" : editText(cell, show))}
            placeholder={excused ? "EX" : undefined}
            onChange={(e) => {
              setText(e.target.value);
              setProblem(null);
            }}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                save();
              } else if (e.key === "Escape" && text !== null) {
                e.preventDefault();
                setText(null);
                setProblem(null);
              }
            }}
          />
          <span className="text-sm text-slate-600">
            {inPoints ? `out of ${Number(show.worth.toFixed(2))}` : "%"}
            {inPoints && look.pct !== null && ` · ${percent(look.pct)}`}
          </span>
        </div>
        {/* Two lines kept for it, so nothing below moves while a click is on its way there. */}
        <div id={`${id}-about`} className="mt-1.5 min-h-10 text-sm text-slate-600">
          {problem ? (
            <p role="alert" className="font-semibold text-red-800">
              {problem}
            </p>
          ) : look.entered || cell.change?.curve ? (
            <p>
              {look.entered ? "Typed in." : "Curved."}
              {!excused && ` ${first}’s own: ${lookText(own)}.`}{" "}
              <button type="button" className="font-semibold text-brand-700 underline underline-offset-2" onClick={() => grid.pick(at, { is: "own" })}>
                Go back to it
              </button>
            </p>
          ) : (
            <p>{inPoints ? "Points, or a percent like 80%." : "A percent, such as 80."}</p>
          )}
        </div>
      </div>
      <fieldset>
        <legend className="grade-label">Status</legend>
        <div className="mt-1 grid grid-cols-2 gap-2">
          {STATUSES.map((s) => (
            <label key={s} className="grade-status" data-status={s === "none" ? undefined : s}>
              <input type="radio" name={`${id}-status`} checked={(look.status ?? "none") === s} onChange={() => grid.pick(at, { is: "status", status: s })} />
              {s === "none" ? "None" : STATUS_WORDS[s]}
            </label>
          ))}
        </div>
        {why && <p className="mt-2 text-sm text-slate-600">{why}</p>}
        {/* A lab's own way to count it, which also takes it off Needs attention. */}
        {acceptable && (
          <AcceptLateWork courseId={grid.data.courseId} labAssignmentId={cell.assignmentId} studentId={grid.row(at.row).studentId} name={grid.row(at.row).name} />
        )}
        {noPolicyLate && !acceptable && (mark || now === 0) && whole !== null && (
          <label className="mt-2 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 size-4.5" checked={now !== 0} onChange={(e) => grid.pick(at, e.target.checked ? { is: "late", off: false } : { is: "own" })} />
            Count this late work ({scoreText(whole, show)})
          </label>
        )}
        {counting && policy?.late_on && off > 0 && (
          <label className="mt-2 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 size-4.5" checked={taken > 0.004} onChange={(e) => grid.pick(at, { is: "late", off: e.target.checked })} />
            Take off {scoreText(taken > 0.004 ? taken : off, { as: "percent", worth: 0 })} for being late ({scoreText(whole, show)} becomes {scoreText(Math.max(0, whole - (taken > 0.004 ? taken : off)), show)})
          </label>
        )}
      </fieldset>
    </>
  );
}

function NoteAndHistory({ at, show, first, status }: { at: At; show: ShownAs; first: string; status: string }) {
  const grid = useGrid();
  const { studentId } = grid.row(at.row);
  const { courseId } = grid.data;
  const [details, setDetails] = useState<Awaited<ReturnType<typeof gradeDetails>> | null>(null);
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const draft = useRef<string | null>(null);
  const { as, worth } = show;

  // Again after each save, for the history.
  useEffect(() => {
    if (status === "saving") return;
    let gone = false;
    gradeDetails(courseId, at.column, studentId, { as, worth }).then(
      (d) => {
        if (gone) return;
        setDetails(d);
        if (!("error" in d)) setNote(d.note);
      },
      () => !gone && setDetails({ error: "Couldn't load the note and history. Check your connection, then close this and open it again." }),
    );
    return () => {
      gone = true;
    };
  }, [courseId, at.column, studentId, as, worth, status]);

  const keep = useCallback(() => {
    const next = draft.current;
    draft.current = null;
    if (next === null || (next || null) === note) return;
    grid.enter([{ at, entry: { note: next || null }, note }], next ? `Note to ${first} saved.` : `Note to ${first} removed.`);
    setNote(next || null);
  }, [grid, at, note, first]);
  const latest = useRef(keep);
  useEffect(() => {
    latest.current = keep;
  });
  useEffect(() => () => latest.current(), []);

  if (details === null) return <p className="text-sm text-slate-600">Loading the note and history…</p>;
  if ("error" in details)
    return (
      <p role="alert" className="text-sm font-semibold text-red-800">
        {details.error}
      </p>
    );
  return (
    <>
      <div data-testid="grade-note">
        {writing ? (
          <>
            <FullEditor
              label={`Note to ${first}`}
              level="short"
              value={note ?? ""}
              onChange={(html) => {
                draft.current = html;
              }}
            />
            <p className="mt-1 text-sm text-slate-600">{first} reads it on their Grades page.</p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className={smallPrimaryButtonClass}
                onClick={() => {
                  keep();
                  setWriting(false);
                }}
              >
                Save note
              </button>
              <button
                type="button"
                className={smallSecondaryButtonClass}
                onClick={() => {
                  draft.current = null;
                  setWriting(false);
                }}
              >
                Cancel
              </button>
            </div>
          </>
        ) : (
          <>
            {note && (
              <>
                <h3 className="grade-label">Note to {first}</h3>
                <RichContent html={note} level="short" className="mt-1 text-sm" />
              </>
            )}
            <button type="button" className={`${smallSecondaryButtonClass} ${note ? "mt-2" : ""}`} onClick={() => setWriting(true)}>
              {note ? "Edit note" : `Add a note to ${first}`}
            </button>
          </>
        )}
      </div>
      {details.history.length > 0 && (
        <div data-testid="grade-history">
          <h3 className="grade-label">History</h3>
          <ul className="mt-1 space-y-1.5 text-sm">
            {details.history.map((h) => (
              <li key={h.at}>
                {h.text} <span className="block text-xs text-slate-600">{h.who && `${h.who} · `}<LocalTime value={h.at} /></span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
