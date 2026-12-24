"use client";

import { useState } from "react";
import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { askedRubric } from "@/lib/graded-answers";
import { highestLevel, levelOf, plainNumber, pointsWord, rowComments, rowPoints, span, takesScore, type RowPoints, type Rubric, type RubricRow } from "@/lib/rubric";

// A rubric to read (docs/rubrics-design.md): before the work, once it's
// scored, and to score yourself with. Students, observers and a teacher's
// preview see the same rows.

export function Tick({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={`${className} shrink-0`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 8.5 6.5 12 13 4.5" />
    </svg>
  );
}

const inOrder = (rubric: Rubric, row: RubricRow) => {
  const at = row.levels.map((_, i) => i);
  return rubric.order === "low" ? at.reverse() : at;
};

function LevelWords({ rubric, row, i, tag }: { rubric: Rubric; row: RubricRow; i: number; tag: string | null }) {
  const l = row.levels[i];
  const points = l.min === l.max ? pointsWord(l.max) : `${span(l)} points`;
  const scored = rubric.scoring === "points";
  return (
    <>
      <span className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="font-semibold text-slate-900">{l.name || (scored ? points : `Level ${i + 1}`)}</span>
        {scored && l.name && <span className="text-slate-600">{points}</span>}
      </span>
      {l.desc && <span className="block whitespace-pre-line text-slate-700">{l.desc}</span>}
      {tag && (
        <span className="mt-1 flex items-center gap-1 font-semibold text-navy">
          <Tick />
          {tag}
        </span>
      )}
    </>
  );
}

const boxClass = (on: boolean) => `min-w-0 rounded-lg border px-3 py-2 sm:flex-1 ${on ? "border-navy bg-gray shadow-[inset_0_0_0_1px_var(--color-navy)]" : "border-itemline bg-white"}`;

/** The rows' levels, side by side, one under the other on a phone. */
function Levels({ rubric, row, at, tag }: { rubric: Rubric; row: RubricRow; at: number; tag: string }) {
  return (
    <ul className="mt-2 flex flex-col gap-1.5 text-sm sm:flex-row sm:flex-wrap [&>li]:sm:basis-32">
      {inOrder(rubric, row).map((i) => (
        <li key={i} className={boxClass(i === at)}>
          <LevelWords rubric={rubric} row={row} i={i} tag={i === at ? tag : null} />
        </li>
      ))}
    </ul>
  );
}

function RowTop({ row, right }: { row: RubricRow; right: string }) {
  return (
    <>
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="min-w-0 text-base font-semibold text-slate-900 [overflow-wrap:anywhere]">{row.title}</h3>
        {right && <p className="shrink-0 text-base font-semibold tabular-nums">{right}</p>}
      </div>
      {row.desc && <p className="mt-0.5 whitespace-pre-line text-sm text-slate-700">{row.desc}</p>}
    </>
  );
}

/** Before the work: every row and level. */
export function RubricToRead({ rubric }: { rubric: Rubric }) {
  return (
    <ul className="divide-y divide-slate-200" data-testid="rubric-to-read">
      {rubric.rows.map((row, i) =>
        row.kind === "note" ? null : (
          <li key={i} className="px-4 py-3">
            <RowTop row={row} right={rubric.scoring === "points" ? pointsWord(row.points) : ""} />
            {row.kind === "points" && rubric.scoring === "points" && <p className="mt-0.5 text-sm text-slate-600">Scored from 0 to {plainNumber(row.points)}.</p>}
            {row.kind === "levels" && <Levels rubric={rubric} row={row} at={-1} tag="" />}
          </li>
        ),
      )}
    </ul>
  );
}

/** Under a question, when the teacher shows how it's scored. */
export function AskedRubric({ ask }: { ask: unknown }) {
  const rubric = askedRubric(ask);
  if (!rubric) return null;
  return (
    <details className="mt-3 overflow-hidden rounded-lg border border-itemline bg-white" data-testid="question-rubric">
      <summary className="min-h-11 cursor-pointer px-4 py-2.5 text-sm font-semibold text-navy">How it’s scored</summary>
      <div className="border-t border-itemline">
        <RubricToRead rubric={rubric} />
      </div>
    </details>
  );
}

/** Under the rows, when the teacher overrode the rubric's score: what the work earned, and the score given. Students and observers see both. */
export function OverrideLine({ gave, final, outOf }: { gave: number; final: number; outOf: number }) {
  return (
    <p className="border-t border-itemline px-4 py-3 text-sm text-slate-700" data-testid="rubric-override">
      The rubric gives {plainNumber(gave)} of {plainNumber(outOf)}.{" "}
      <span className="font-semibold text-slate-900">
        The teacher changed the score to {plainNumber(final)} of {plainNumber(outOf)}.
      </span>
    </p>
  );
}

/** Once it's scored: the level reached and what full points take; "Show every level" shows the rest. */
export function RubricResult({
  rubric,
  earned,
  comments,
  title,
  who = null,
  footer,
}: {
  rubric: Rubric;
  earned: unknown;
  comments: unknown;
  title: string;
  /** The student's name, for an observer. */
  who?: string | null;
  footer?: React.ReactNode;
}) {
  const [every, setEvery] = useState(false);
  const points = rowPoints(rubric, earned);
  const said = rowComments(rubric, comments);
  const scored = rubric.scoring === "points";
  const rows = rubric.rows.map((row, i) => ({ row, i })).filter(({ row, i }) => takesScore(rubric, row) || said[i]);
  if (rows.length === 0) return null;
  return (
    <section className="panel overflow-hidden" data-testid="rubric-result">
      <header className="bar flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2">
        <h2 className="text-lg font-bold">{title}</h2>
        {rows.some(({ row }) => row.kind === "levels") && (
          <button type="button" className={smallSecondaryButtonClass} aria-pressed={every} onClick={() => setEvery(!every)}>
            {every ? `Show only what ${who ?? "I"} reached` : "Show every level"}
          </button>
        )}
      </header>
      <ul className="divide-y divide-slate-200">
        {rows.map(({ row, i }) => {
          const p = points[i];
          const at = levelOf(row, p);
          const best = row.levels.length ? highestLevel(row) : -1;
          const got = row.levels[at];
          const top = row.levels[best];
          return (
            <li key={i} className="px-4 py-3" data-testid="rubric-result-row">
              <RowTop row={row} right={!scored || !takesScore(rubric, row) ? "" : p === null ? "Not scored" : `${plainNumber(p)} of ${plainNumber(row.points)}`} />
              {every && row.kind === "levels" && <Levels rubric={rubric} row={row} at={at} tag={who ? `${who}’s level` : "Your level"} />}
              {!every && got && (got.name || got.desc) && (
                <p className="mt-1 text-sm whitespace-pre-line text-slate-900">
                  {got.name && <span className="font-semibold">{got.name}.</span>} {got.desc}
                </p>
              )}
              {!every && row.kind === "points" && scored && p !== null && p >= row.points && <p className="mt-1 text-sm text-slate-900">All the points.</p>}
              {!every && got && at !== best && top.desc && (
                <p className="mt-1 text-sm whitespace-pre-line text-slate-700">
                  <span className="font-semibold">{scored ? "For full points:" : "To reach the top level:"}</span> {top.desc}
                </p>
              )}
              {said[i] && (
                <div className="mt-2 border-l-[3px] border-itemline pl-3 text-sm text-slate-900">
                  <p className="font-semibold">{who ? "Teacher" : "Your teacher"}</p>
                  <p className="whitespace-pre-line [overflow-wrap:anywhere]">{said[i]}</p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {footer}
    </section>
  );
}

/** Picking a level in each row: a student scoring their own work. */
export function RubricToPick({ rubric, points, onPick, disabled }: { rubric: Rubric; points: RowPoints; onPick: (row: number, points: number | null) => void; disabled: boolean }) {
  return (
    <ul className="divide-y divide-slate-200">
      {rubric.rows.map((row, i) => {
        if (!takesScore(rubric, row)) return null;
        const p = points[i];
        const at = levelOf(row, p);
        return (
          <li key={i} className="px-4 py-3" data-testid="self-score-row">
            <RowTop row={row} right={rubric.scoring === "points" ? pointsWord(row.points) : ""} />
            {row.kind === "levels" ? (
              <div className="mt-2 flex flex-col gap-1.5 text-sm sm:flex-row sm:flex-wrap" role="group" aria-label={row.title}>
                {inOrder(rubric, row).map((n) => (
                  <button key={n} type="button" disabled={disabled} aria-pressed={n === at} onClick={() => onPick(i, n === at ? null : row.levels[n].max)} className={`flex min-h-11 flex-col justify-start text-left sm:basis-32 ${boxClass(n === at)} enabled:hover:bg-gray`}>
                    <LevelWords rubric={rubric} row={row} i={n} tag={n === at ? "You picked this" : null} />
                  </button>
                ))}
              </div>
            ) : (
              <label className="mt-2 flex items-center gap-2 text-sm">
                <input
                  key={disabled ? "sent" : "open"}
                  defaultValue={p === null ? "" : plainNumber(p)}
                  disabled={disabled}
                  inputMode="decimal"
                  aria-label={`${row.title} points`}
                  className="box-input w-20 px-2 tabular-nums"
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    onPick(i, e.target.value.trim() && Number.isFinite(n) && n >= 0 && n <= row.points ? Math.round(n * 100) / 100 : null);
                  }}
                />
                of {plainNumber(row.points)}
              </label>
            )}
          </li>
        );
      })}
    </ul>
  );
}
