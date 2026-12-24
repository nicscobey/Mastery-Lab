"use client";

import { useEffect, useState } from "react";
import { oneDecimal } from "@/lib/letters";
import { getScoreComparison, setHideComparisons } from "@/lib/grades-page-actions";
import { comparisonText, MIN_SCORES, type ScoreComparison as Comparison } from "@/lib/score-comparison";

// How the class did on one score: a sentence and a simple bar, with the box
// plot one tap away (docs/grades-page-design.md). Read when a score is
// opened, never with the page.

const LINK = "min-h-8 font-semibold text-brand-700 underline underline-offset-2";
const at = (n: number) => `${Math.min(100, Math.max(0, n))}%`;

export function ScoreComparison({
  courseId,
  activityId,
  studentId,
  score,
  who,
  whose,
  hidden,
  setHidden,
}: {
  courseId: string;
  activityId: string;
  /** The student an observer is looking at; null on a student's own page. */
  studentId: string | null;
  score: number;
  /** "You", or the student's name. */
  who: string;
  whose: string;
  hidden: boolean;
  setHidden: (hide: boolean) => void;
}) {
  const [got, setGot] = useState<{ comparison?: Comparison; error?: string } | null>(null);
  const [tries, setTries] = useState(0);
  const [box, setBox] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (hidden) return;
    let on = true;
    getScoreComparison(courseId, activityId, studentId)
      .catch(() => ({ error: "Couldn’t load how the class did. Check your connection and try again." }))
      .then((r) => on && setGot(r));
    return () => {
      on = false;
    };
  }, [courseId, activityId, studentId, hidden, tries]);

  async function hide(to: boolean) {
    setError(null);
    setHidden(to);
    const r = await setHideComparisons(to).catch(() => ({ error: "Couldn’t save that. Check your connection and try again." }));
    if (r.error) {
      setHidden(!to);
      setError(r.error);
    }
  }

  const c = got?.comparison;
  if (!hidden && (c?.state === "none" || c?.state === "off")) return null;
  return (
    <div className="rounded-lg border border-itemline bg-white px-4 py-3 text-sm" data-testid="score-comparison">
      {hidden ? (
        <p className="text-slate-700">
          Class comparisons are hidden on all {whose} scores.{" "}
          <button type="button" className={LINK} onClick={() => hide(false)}>
            Show them
          </button>
        </p>
      ) : got === null ? (
        <p className="text-slate-600">Loading how the class did…</p>
      ) : !c ? (
        <p className="text-slate-900" role="alert">
          {got.error}{" "}
          <button
            type="button"
            className={LINK}
            onClick={() => {
              setGot(null);
              setTries(tries + 1);
            }}
          >
            Try again
          </button>
        </p>
      ) : c.state !== "shown" ? (
        <p className="text-slate-700">Not enough scores yet to show how the class did. It takes at least {MIN_SCORES}.</p>
      ) : (
        <>
          <h4 className="font-semibold text-navy">How the class did</h4>
          <p className="mt-1 text-slate-900" data-testid="comparison-text">
            {comparisonText(c, score, who)}
          </p>
          <Plot c={c} score={score} who={who} box={box} />
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 print:hidden">
            <button type="button" className="btn btn-small btn-plain" onClick={() => setBox(!box)}>
              {box ? "Back to the simple bar" : "See the box plot"}
            </button>
            <button type="button" className={LINK} onClick={() => hide(true)}>
              Hide class comparisons
            </button>
          </div>
        </>
      )}
      {error && (
        <p className="mt-2 text-red-800" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const INK = "bg-[#4a535e]";

function Plot({ c, score, who, box }: { c: Extract<Comparison, { state: "shown" }>; score: number; who: string; box: boolean }) {
  const n = (v: number) => `${oneDecimal(v)}%`;
  const wide = (from: number, to: number) => ({ left: at(from), width: `calc(${at(to)} - ${at(from)})` });
  // The name stays inside the box at either end.
  const shift = score < 15 ? "0" : score > 85 ? "-100%" : "-50%";
  return (
    <>
      <div className="mt-3 max-w-[560px] px-2.5">
        <div
          className="relative h-16"
          role="img"
          aria-label={`Lowest ${n(c.low)}, lower quarter ${n(c.q1)}, middle ${n(c.middle)}, upper quarter ${n(c.q3)}, highest ${n(c.high)}. ${who}: ${n(score)}.`}
        >
          {box ? (
            <>
              <span className="absolute inset-x-0 top-[62px] h-px bg-itemline" />
              <span className={`absolute top-[38px] h-0.5 ${INK}`} style={wide(c.low, c.high)} />
              <span className={`absolute top-[31px] h-4 w-0.5 ${INK}`} style={{ left: at(c.low) }} />
              <span className={`absolute top-[31px] -ml-0.5 h-4 w-0.5 ${INK}`} style={{ left: at(c.high) }} />
              <span className="absolute top-[27px] h-6 min-w-1 rounded-[3px] border-2 border-[#4a535e] bg-[#e2e4e7]" style={wide(c.q1, c.q3)} />
              <span className={`absolute top-[27px] -ml-px h-6 w-0.5 ${INK}`} style={{ left: at(c.middle) }} />
            </>
          ) : (
            <>
              <span className="absolute inset-x-0 top-8 h-3.5 rounded-full bg-[#e2e4e7]" />
              <span className="absolute top-8 h-3.5 min-w-1 rounded bg-[#7c8794]" style={wide(c.q1, c.q3)} />
            </>
          )}
          <span className="absolute top-0 text-sm font-bold whitespace-nowrap text-navy" style={{ left: at(score), transform: `translateX(${shift})` }}>
            {who}
          </span>
          <span className="absolute top-[22px] -ml-0.5 h-[34px] w-1 rounded-full bg-navy shadow-[0_0_0_2px_#fff]" style={{ left: at(score) }} />
        </div>
        <div className="flex justify-between text-xs text-slate-600" aria-hidden="true">
          <span>0%</span>
          <span>50%</span>
          <span>100%</span>
        </div>
      </div>
      {box ? (
        <>
          <dl className="mt-3 grid max-w-[580px] grid-cols-5 text-center" data-testid="box-plot-numbers">
            {(
              [
                ["Lowest", c.low],
                ["Box starts", c.q1],
                ["Middle", c.middle],
                ["Box ends", c.q3],
                ["Highest", c.high],
              ] as const
            ).map(([word, v]) => (
              <div key={word}>
                <dt className="text-xs text-slate-600">{word}</dt>
                <dd className="font-semibold tabular-nums">{n(v)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-slate-700">
            Half the class is inside the box, and half scored above the line in its middle. The thin lines reach the lowest and highest of {c.count} scores.
          </p>
        </>
      ) : (
        <p className="mt-2 flex items-center gap-2 text-slate-600">
          <span className="inline-block h-3 w-[22px] shrink-0 rounded-[3px] bg-[#7c8794]" aria-hidden="true" />
          The middle half of the class
        </p>
      )}
    </>
  );
}
