"use client";

import { useEffect, useRef, useState } from "react";
import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Tick } from "@/app/ui/rubric/view";
import { levelOf, plainNumber, pointsWord, rowsLeft, rowsSum, rowsWord, span, takesScore, type RowPoints, type Rubric, type RubricRow } from "@/lib/rubric";
import { atMostTwoDecimals } from "@/lib/two-decimals";

// Scoring work row by row (docs/rubrics-design.md): the same rows in the
// hand-in grader and in Grade answers. One click a row, or a number key.

type Pick = { name: string; points: number; min: number; max: number; /** Its place among the row's levels; -1 in a row of points alone. */ level: number };

/** The buttons of a row, in the order they're shown. None: a box alone. */
function picksOf(rubric: Rubric, row: RubricRow): Pick[] {
  const list =
    row.kind === "levels"
      ? row.levels.map((l, level) => ({ name: l.name, points: l.max, min: l.min, max: l.max, level }))
      : row.kind === "points" && Number.isInteger(row.points) && row.points <= 10
        ? Array.from({ length: row.points + 1 }, (_, n) => ({ name: "", points: row.points - n, min: row.points - n, max: row.points - n, level: -1 }))
        : [];
  return rubric.order === "low" ? list.reverse() : list;
}

/** A short range has a button for each of its numbers. */
const numbersIn = (p: Pick) => (p.min === p.max || p.max - p.min > 4 || !Number.isInteger(p.min) || !Number.isInteger(p.max) ? null : Array.from({ length: p.max - p.min + 1 }, (_, n) => p.max - n));

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) && !(t instanceof HTMLInputElement && ["checkbox", "radio", "button"].includes(t.type));

export type SelfScore = { name: string; points: RowPoints };

export function ScoreRows({
  rubric,
  points,
  comments,
  onPoints,
  onComment,
  keys,
  descriptions,
  self,
}: {
  rubric: Rubric;
  points: RowPoints;
  comments: string[];
  onPoints: (row: number, value: number | null) => void;
  onComment: (row: number, text: string) => void;
  /** Number keys pick in the first row without a score. */
  keys: boolean;
  /** Every level's description, not only the one picked. */
  descriptions: boolean;
  self?: SelfScore | null;
}) {
  const next = keys ? rubric.rows.findIndex((row, i) => takesScore(rubric, row) && (points[i] ?? null) === null) : -1;
  useEffect(() => {
    if (next < 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey || !/^[1-9]$/.test(e.key) || document.querySelector("dialog[open]")) return;
      const pick = picksOf(rubric, rubric.rows[next])[Number(e.key) - 1];
      if (!pick) return;
      e.preventDefault();
      onPoints(next, pick.points);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return (
    <ol className="divide-y divide-slate-200" data-testid="score-rows">
      {rubric.rows.map((row, i) => (
        <Row
          key={i}
          {...{ rubric, row, descriptions }}
          value={points[i] ?? null}
          comment={comments[i] ?? ""}
          now={i === next}
          mine={self ? { name: self.name, points: self.points[i] ?? null } : null}
          onPoints={(v) => onPoints(i, v)}
          onComment={(t) => onComment(i, t)}
        />
      ))}
    </ol>
  );
}

function Row({
  rubric,
  row,
  value,
  comment,
  now,
  descriptions,
  mine,
  onPoints,
  onComment,
}: {
  rubric: Rubric;
  row: RubricRow;
  value: number | null;
  comment: string;
  now: boolean;
  descriptions: boolean;
  mine: { name: string; points: number | null } | null;
  onPoints: (v: number | null) => void;
  onComment: (t: string) => void;
}) {
  const [talking, setTalking] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const takes = takesScore(rubric, row);
  const scored = rubric.scoring === "points";
  const at = levelOf(row, value);
  const on = (p: Pick) => (p.level >= 0 ? p.level === at : p.points === value);
  const theirs = (p: Pick) => mine?.points !== null && mine?.points !== undefined && (p.level >= 0 ? levelOf(row, mine.points) === p.level : mine.points === p.points);
  const talk = talking || comment !== "" || !takes;
  const look = (yes: boolean) => (yes ? "bg-navy text-white" : "bg-white text-slate-900 hover:bg-gray");
  const give = (v: number) => onPoints(v === value ? null : v);
  const picks = takes ? picksOf(rubric, row) : [];
  const desc = at >= 0 && !descriptions ? row.levels[at].desc : "";
  return (
    <li className={`space-y-2 px-4 py-3 ${now ? "bg-gray shadow-[inset_4px_0_0_var(--color-accent-600)]" : ""}`} data-testid="score-row" data-now={now || undefined}>
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 pt-1 text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">{row.title}</p>
        <div className="flex shrink-0 items-center gap-3">
          {!talk && (
            <button
              type="button"
              className="min-h-8 text-sm font-medium text-brand-700 underline-offset-2 hover:underline"
              aria-label={`Comment on ${row.title}`}
              onClick={() => {
                setTalking(true);
                setTimeout(() => box.current?.focus(), 0);
              }}
            >
              + Comment
            </button>
          )}
          {takes && scored && <PointsBox row={row} value={value} onPoints={onPoints} />}
        </div>
      </div>
      {row.desc && descriptions && <p className="text-sm whitespace-pre-line text-slate-700">{row.desc}</p>}
      {picks.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={row.title}>
          {picks.map((p, n) => {
            const each = scored ? numbersIn(p) : null;
            const name = p.name || (p.level >= 0 && !scored ? `Level ${p.level + 1}` : "");
            const say = [name, scored && pointsWord(p.points)].filter(Boolean).join(", ");
            const inside = (
              <>
                {now && n < 9 && <kbd className="rounded border border-box bg-white px-1 text-xs font-semibold text-slate-700">{n + 1}</kbd>}
                {name && <span className="font-semibold">{name}</span>}
                {scored && !each && <span className="tabular-nums">{p.min === p.max ? plainNumber(p.max) : span(p)}</span>}
                {theirs(p) && <span className="rounded bg-late px-1.5 text-xs font-semibold text-lateink">{mine!.name}</span>}
              </>
            );
            return each ? (
              <span key={n} className={`flex min-h-9 items-stretch overflow-hidden rounded-lg border text-sm ${on(p) ? "border-navy" : "border-box"}`}>
                <button type="button" className={`flex items-center gap-1.5 py-1 pr-1.5 pl-2.5 ${look(on(p))}`} aria-label={say} aria-pressed={on(p)} onClick={() => (on(p) ? onPoints(null) : onPoints(p.points))}>
                  {inside}
                </button>
                {each.map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`min-w-8 border-l border-itemline px-1.5 font-semibold tabular-nums ${look(v === value)} ${v === value ? "shadow-[inset_0_0_0_2px_#fff]" : ""}`}
                    aria-pressed={v === value}
                    aria-label={`${name ? `${name}, ` : ""}${pointsWord(v)}`}
                    onClick={() => give(v)}
                  >
                    {plainNumber(v)}
                  </button>
                ))}
              </span>
            ) : (
              <button
                key={n}
                type="button"
                className={`flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm ${on(p) ? "border-navy" : "border-box"} ${look(on(p))}`}
                aria-pressed={on(p)}
                aria-label={say || undefined}
                onClick={() => (on(p) ? onPoints(null) : onPoints(p.points))}
              >
                {inside}
              </button>
            );
          })}
        </div>
      )}
      {takes && picks.length === 0 && mine?.points != null && (
        <p className="text-sm text-slate-700">
          {mine.name}: {plainNumber(mine.points)}
        </p>
      )}
      {scored && value !== null && value > row.points && <p className="text-sm font-semibold text-accent-700">{plainNumber(value - row.points)} extra</p>}
      {desc && <p className="text-sm whitespace-pre-line text-slate-700">{desc}</p>}
      {descriptions && row.levels.some((l) => l.desc) && (
        <ul className="space-y-1 text-sm text-slate-700">
          {row.levels.map(
            (l, n) =>
              l.desc && (
                <li key={n} className="whitespace-pre-line">
                  <span className="font-semibold text-slate-900">{l.name || (scored ? span(l) : `Level ${n + 1}`)}:</span> {l.desc}
                </li>
              ),
          )}
        </ul>
      )}
      {talk && (
        <textarea
          ref={box}
          rows={2}
          maxLength={2000}
          value={comment}
          onChange={(e) => {
            setTalking(true);
            onComment(e.target.value);
          }}
          aria-label={`Comment on ${row.title}`}
          placeholder="Comment for the student"
          className="box-input block field-sizing-content w-full resize-none px-2 py-1.5"
        />
      )}
    </li>
  );
}

/** Any number of points; more than the row's is extra. */
function PointsBox({ row, value, onPoints }: { row: RubricRow; value: number | null; onPoints: (v: number | null) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const read = (t: string): number | null | undefined => {
    if (!t.trim()) return null;
    const n = Number(t);
    return n >= 0 && n <= 1000 && atMostTwoDecimals(n) ? n : undefined;
  };
  const wrong = typed !== null && read(typed) === undefined;
  return (
    <label className="flex shrink-0 items-center gap-1.5 text-sm text-slate-600">
      <input
        value={typed ?? (value === null ? "" : plainNumber(value))}
        onChange={(e) => {
          setTyped(e.target.value);
          const v = read(e.target.value);
          if (v !== undefined) onPoints(v);
        }}
        onBlur={() => setTyped(null)}
        inputMode="decimal"
        aria-label={`${row.title} points, out of ${plainNumber(row.points)}`}
        aria-invalid={wrong || undefined}
        className="box-input w-14 px-2 text-right text-slate-900 tabular-nums"
      />
      of {plainNumber(row.points)}
    </label>
  );
}

/** "2 rows left", or "Every row scored". */
export function RowsState({ rubric, points }: { rubric: Rubric; points: RowPoints }) {
  if (!rubric.rows.some((r) => takesScore(rubric, r))) return null;
  const left = rowsLeft(rubric, points);
  return left ? (
    <span className="rounded-md bg-late px-2 py-0.5 text-sm font-semibold text-lateink" data-testid="rows-left">
      {rowsWord(left)} left
    </span>
  ) : (
    <span className="flex items-center gap-1 text-sm font-semibold text-accent-700" data-testid="rows-left">
      <Tick />
      Every row scored
    </span>
  );
}

/** "Full points" and "Clear", for every row at once. */
export function AllRows({ rubric, points, onAll }: { rubric: Rubric; points: RowPoints; onAll: (points: RowPoints) => void }) {
  return (
    <>
      <button type="button" className={smallSecondaryButtonClass} onClick={() => onAll(rubric.rows.map((r) => (takesScore(rubric, r) ? r.points : null)))}>
        {rubric.scoring === "points" ? "Full points" : "Top level in each"}
      </button>
      <button type="button" className={smallSecondaryButtonClass} disabled={rowsSum(points) === null} onClick={() => onAll(rubric.rows.map(() => null))}>
        Clear
      </button>
    </>
  );
}
