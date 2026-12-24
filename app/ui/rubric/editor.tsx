"use client";

import { useRef } from "react";
import { secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { MenuLine } from "@/app/ui/menu";
import { CloseIcon } from "@/app/ui/pop-up";
import {
  draftTop,
  draftTotal,
  FIRST_START,
  levelNames,
  MAX_LEVELS,
  MAX_ROWS,
  newRowId,
  overlap,
  plainNumber,
  pointsWord,
  readSpan,
  rowsWord,
  spreadText,
  type DraftRow,
  type RubricDraft,
  type RubricRowKind,
} from "@/lib/rubric";

// The rubric editor (docs/rubrics-design.md): the same one on a rubric's page,
// in a hand-in's settings and on a question. It shows a draft and hands back
// the next one; whoever uses it decides when to save.

/** The three dots of a row's menu. */
export function DotsIcon() {
  return (
    <svg viewBox="0 0 20 20" className="size-5" fill="currentColor" aria-hidden="true">
      <circle cx="4" cy="10" r="1.6" />
      <circle cx="10" cy="10" r="1.6" />
      <circle cx="16" cy="10" r="1.6" />
    </svg>
  );
}

export function Segments<T extends string>({ label, value, choices, onChange, disabled }: { label: string; value: T; choices: [T, string][]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {choices.map(([v, text]) => (
        <button key={v} type="button" className="segment" aria-pressed={v === value} disabled={disabled} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** Grows with what's typed. */
function Note({ value, onChange, label, placeholder, rows, max = 1000 }: { value: string; onChange: (v: string) => void; label: string; placeholder: string; rows: number; max?: number }) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      placeholder={placeholder}
      rows={rows}
      maxLength={max}
      className="box-input mt-1.5 block field-sizing-content w-full resize-none px-2 py-1.5 text-sm"
    />
  );
}

const filled = (row: DraftRow, top: number, range: boolean): DraftRow => {
  const points = spreadText(top, row.levels.length, range);
  return { ...row, levels: row.levels.map((l, i) => ({ ...l, points: points[i] })) };
};
/** After adding or removing a level: points still as they were filled in are filled in again; points typed by hand stay. */
const recounted = (row: DraftRow, levels: DraftRow["levels"], range: boolean): DraftRow => {
  const top = draftTop(row);
  const before = spreadText(top, row.levels.length, range);
  const next = { ...row, levels };
  return row.levels.every((l, i) => l.points === before[i]) ? filled(next, top, range) : next;
};
/** A new row looks like the last one with levels. */
export function freshRow(d: RubricDraft, points = 4): DraftRow {
  const like = d.rows.findLast((r) => r.kind === "levels" && r.levels.length > 1);
  const names = like ? like.levels.map((l) => l.name) : levelNames(FIRST_START.names, FIRST_START.levels);
  const row: DraftRow = { id: newRowId(), title: "", desc: "", kind: "levels", points: String(points), levels: names.map((name) => ({ name, points: "", desc: "" })) };
  return filled(row, points, d.range);
}

export function RubricEditor({ draft, onChange, stacked = false, questionOnly = false }: { draft: RubricDraft; onChange: (next: RubricDraft) => void; /** In a pop-up: a row's name above its levels. */ stacked?: boolean; /** On a question: always points. */ questionOnly?: boolean }) {
  const scoring = draft.scoring === "points";
  const setRow = (id: number, next: (row: DraftRow) => DraftRow) => onChange({ ...draft, rows: draft.rows.map((r) => (r.id === id ? next(r) : r)) });
  const list = useRef<HTMLOListElement>(null);
  const focusRow = (index: number) => setTimeout(() => list.current?.children[index]?.querySelector("input")?.focus(), 0);
  const total = draftTotal(draft);

  return (
    <section className="panel" aria-label="Rubric rows" data-testid="rubric-editor">
      <header className="bar flex flex-wrap items-center gap-x-6 gap-y-2 rounded-t-[9px] px-4 py-2">
        <h2 className="text-lg font-bold" data-testid="rubric-total">
          {scoring ? pointsWord(total) : "No points"} <span className="text-sm font-medium">· {rowsWord(draft.rows.length)}</span>
        </h2>
        <div className="ml-auto flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          {!questionOnly && (
            <Segments label="What it’s for" value={draft.scoring} choices={[["points", "Points"], ["feedback", "Feedback only"]]} onChange={(scoring) => onChange({ ...draft, scoring })} />
          )}
          {scoring && (
            <Segments
              label="Points in each level"
              value={draft.range ? "range" : "one"}
              choices={[["one", "One score a level"], ["range", "A range"]]}
              onChange={(v) => {
                const range = v === "range";
                if (range !== draft.range) onChange({ ...draft, range, rows: draft.rows.map((r) => (r.kind === "levels" ? filled(r, draftTop(r), range) : r)) });
              }}
            />
          )}
          <Segments label="Order of the levels" value={draft.order} choices={[["high", "Highest first"], ["low", "Lowest first"]]} onChange={(order) => onChange({ ...draft, order })} />
        </div>
      </header>
      <ol ref={list} className="divide-y divide-slate-200">
        {draft.rows.map((row, i) => (
          <Row
            key={row.id}
            row={row}
            n={i + 1}
            draft={draft}
            stacked={stacked}
            onChange={(next) => setRow(row.id, next)}
            onMove={(by) => {
              const rows = [...draft.rows];
              [rows[i], rows[i + by]] = [rows[i + by], rows[i]];
              onChange({ ...draft, rows });
              focusRow(i + by);
            }}
            onCopy={() => {
              onChange({ ...draft, rows: draft.rows.toSpliced(i + 1, 0, { ...row, id: newRowId(), title: `${row.title} (copy)`.trim() }) });
              focusRow(i + 1);
            }}
            onDelete={() => {
              onChange({ ...draft, rows: draft.rows.filter((r) => r.id !== row.id) });
              focusRow(Math.max(0, i - 1));
            }}
          />
        ))}
      </ol>
      <div className="border-t border-itemline px-4 py-3">
        <button
          type="button"
          className={secondaryButtonClass}
          disabled={draft.rows.length >= MAX_ROWS}
          data-testid="rubric-add-row"
          onClick={() => {
            onChange({ ...draft, rows: [...draft.rows, freshRow(draft)] });
            focusRow(draft.rows.length);
          }}
        >
          + Add a row
        </button>
        {draft.rows.length >= MAX_ROWS && <span className="ml-3 text-sm text-slate-600">A rubric can have up to {MAX_ROWS} rows.</span>}
      </div>
    </section>
  );
}

function Row({
  row,
  n,
  draft,
  stacked,
  onChange,
  onMove,
  onCopy,
  onDelete,
}: {
  row: DraftRow;
  n: number;
  draft: RubricDraft;
  stacked: boolean;
  onChange: (next: (row: DraftRow) => DraftRow) => void;
  onMove: (by: -1 | 1) => void;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const scoring = draft.scoring === "points";
  const who = row.title.trim() || `Row ${n}`;
  const top = draftTop(row);
  const clash = scoring && row.kind === "levels" ? overlap(row) : null;
  const set = (change: Partial<DraftRow>) => onChange((r) => ({ ...r, ...change }));
  const setLevel = (i: number, change: Partial<DraftRow["levels"][number]>) => onChange((r) => ({ ...r, levels: r.levels.map((l, j) => (j === i ? { ...l, ...change } : l)) }));
  const setKind = (kind: RubricRowKind) =>
    onChange((r) => {
      if (kind === "levels") return r.levels.length > 1 ? { ...r, kind } : { ...freshRow(draft, draftTop(r) || 4), id: r.id, title: r.title, desc: r.desc };
      return { ...r, kind, points: kind === "points" ? plainNumber(draftTop(r) || 4) : r.points };
    });
  const act = (run: () => void) => () => {
    menu.current?.removeAttribute("open");
    run();
  };
  // Typing the row's points fills in its levels; the levels typed by hand give the row's points.
  const typed = readSpan(row.points);
  const shownPoints = row.kind === "levels" && (typed?.max ?? -1) !== top && row.points.trim() !== "" && typed ? plainNumber(top) : row.points;
  const order = row.levels.map((_, i) => i);
  if (draft.order === "low") order.reverse();
  const item = (text: string, run: () => void, extra: { disabled?: boolean; className?: string } = {}) => (
    <button type="button" className={`menu-item ${extra.className ?? ""}`} disabled={extra.disabled} onClick={act(run)}>
      {text}
    </button>
  );

  return (
    <li className={`grid gap-4 px-4 py-4 ${stacked ? "" : "lg:grid-cols-[16rem_minmax(0,1fr)]"}`} data-testid="rubric-row">
      <div className="min-w-0">
        <input
          value={row.title}
          onChange={(e) => set({ title: e.target.value })}
          aria-label={`Row ${n} name`}
          placeholder="What you’re scoring"
          maxLength={200}
          className="box-input block w-full px-2 font-semibold"
        />
        <Note value={row.desc} onChange={(desc) => set({ desc })} label={`Row ${n} note`} placeholder="More about it (optional)" rows={2} />
        <div className="relative mt-1.5 flex items-center justify-between gap-2">
          {row.kind === "levels" && scoring ? (
            <label className="flex items-center gap-2 text-sm font-semibold text-navy">
              <input
                value={shownPoints}
                onChange={(e) => {
                  const points = e.target.value;
                  const p = readSpan(points);
                  onChange((r) => (p && p.max > 0 && p.max <= 1000 ? filled({ ...r, points }, p.max, draft.range) : { ...r, points }));
                }}
                inputMode="decimal"
                aria-label={`${who} points`}
                className="box-input w-16 px-2 tabular-nums"
              />
              points
            </label>
          ) : (
            <p className="text-sm font-semibold text-navy">{row.kind === "note" ? "Comment only" : scoring ? pointsWord(top) : "No points"}</p>
          )}
          <details ref={menu} className="relative">
            <summary className="icon-button cursor-pointer list-none text-navy [&::-webkit-details-marker]:hidden" aria-label={`More for ${who}`}>
              <DotsIcon />
            </summary>
            <div className="menu menu-sheet paper absolute right-0 z-30 mt-1 w-60 sm:left-0 lg:right-auto">
              {item("Move up", () => onMove(-1), { disabled: n === 1 })}
              {item("Move down", () => onMove(1), { disabled: n === draft.rows.length })}
              {item("Copy this row", onCopy, { disabled: draft.rows.length >= MAX_ROWS })}
              <MenuLine />
              {row.kind !== "levels" && item("Score with levels", () => setKind("levels"))}
              {row.kind !== "points" && item(scoring ? "Points only, no levels" : "No levels", () => setKind("points"))}
              {row.kind !== "note" && item(scoring ? "Comment only, no points" : "Comment only", () => setKind("note"))}
              <MenuLine />
              {item("Delete this row", onDelete, { className: "menu-remove", disabled: draft.rows.length === 1 })}
            </div>
          </details>
        </div>
      </div>
      <div className="min-w-0">
        {row.kind === "levels" && (
          <div className="flex flex-wrap items-stretch gap-2">
            {order.map((i) => {
              const l = row.levels[i];
              const what = `${who}, level ${i + 1}`;
              return (
                <div key={i} className="min-w-0 flex-[1_1_150px] rounded-lg border border-box bg-white p-2" data-testid="rubric-level">
                  <div className="flex items-center gap-1">
                    <input
                      value={l.name}
                      onChange={(e) => setLevel(i, { name: e.target.value })}
                      aria-label={`${what} name`}
                      placeholder="Name"
                      maxLength={60}
                      className="box-input min-w-0 flex-1 px-2 font-semibold"
                    />
                    {row.levels.length > 2 && (
                      <button type="button" className="icon-button shrink-0 text-slate-600" aria-label={`Remove the level ${l.name || i + 1} in ${who}`} onClick={() => onChange((r) => recounted(r, r.levels.toSpliced(i, 1), draft.range))}>
                        <CloseIcon className="size-4" />
                      </button>
                    )}
                  </div>
                  {scoring && (
                    <label className="mt-1.5 flex items-center gap-2 text-sm text-slate-600">
                      <input value={l.points} onChange={(e) => setLevel(i, { points: e.target.value })} aria-label={`${what} points`} placeholder="0" aria-invalid={readSpan(l.points) ? undefined : true} className="box-input w-20 px-2 tabular-nums" />
                      points
                    </label>
                  )}
                  <Note value={l.desc} onChange={(desc) => setLevel(i, { desc })} label={`${what} description`} placeholder="What this level looks like" rows={3} />
                </div>
              );
            })}
            {row.levels.length < MAX_LEVELS && (
              <button
                type="button"
                aria-label={`Add a level to ${who}`}
                className="flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-dashed border-box px-3 text-sm font-semibold text-navy hover:bg-gray"
                onClick={() => onChange((r) => recounted(r, r.levels.toSpliced(-1, 0, { name: "", points: "", desc: "" }), draft.range))}
              >
                + Level
              </button>
            )}
          </div>
        )}
        {clash !== null && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            Two levels both include {plainNumber(clash)}. Change one, so it’s clear which level that score is.
          </p>
        )}
        {row.kind === "points" && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {scoring ? (
              <label className="flex items-center gap-2 text-slate-600">
                Scored from 0 to
                <input value={row.points} onChange={(e) => set({ points: e.target.value })} inputMode="decimal" aria-label={`${who} points`} className="box-input w-16 px-2 tabular-nums" />
                points
              </label>
            ) : (
              <p className="text-slate-600">No levels.</p>
            )}
            <button type="button" className={smallSecondaryButtonClass} onClick={() => setKind("levels")}>
              Add levels
            </button>
          </div>
        )}
        {row.kind === "note" && <p className="rounded-lg border border-dashed border-box px-3 py-2.5 text-sm text-slate-600">You write a comment here for each student when you grade.</p>}
      </div>
    </li>
  );
}
