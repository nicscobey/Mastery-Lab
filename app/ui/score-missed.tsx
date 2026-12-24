"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LocalTime } from "@/app/ui/local-time";
import type { GradeWords } from "@/app/ui/my-grades";
import { pointsWord, practicedText, pts, readySkills, skillsToGo, stillWorth, type MissedWork } from "@/lib/after-score";
import { getMissedOnScore } from "@/lib/missed-practice-actions";
import { missedPracticePath } from "@/lib/paths";

// The skills that cost points, in an opened quiz or test score on Grades
// (docs/after-score-design.md). Read when the score is opened, never with the
// page. An observer sees the same, with nothing to open.

export function ScoreMissed({ courseId, periodTestId, studentId, w, canOpen }: { courseId: string; periodTestId: string; studentId: string | null; w: GradeWords; canOpen: boolean }) {
  const [got, setGot] = useState<{ work?: MissedWork | null; error?: string } | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let on = true;
    getMissedOnScore(courseId, periodTestId, studentId)
      .catch(() => ({ error: "Couldn’t load the skills that cost points. Check your connection and try again." }))
      .then((r) => on && setGot(r));
    return () => {
      on = false;
    };
  }, [courseId, periodTestId, studentId, tries]);

  const work = got?.work;
  // Nothing lost on a skill, or a score with no paper behind it.
  if (got && !got.error && !work?.skills.length) return null;
  return (
    <div className="rounded-lg border border-itemline bg-white px-4 py-3 text-sm" data-testid="score-missed">
      {got === null ? (
        <p className="text-slate-600">Loading the skills that cost points…</p>
      ) : !work ? (
        <p className="text-slate-900" role="alert">
          {got.error}{" "}
          <button
            type="button"
            className="min-h-8 font-semibold text-brand-700 underline underline-offset-2"
            onClick={() => {
              setGot(null);
              setTries(tries + 1);
            }}
          >
            Try again
          </button>
        </p>
      ) : (
        <>
          <h4 className="font-semibold text-navy">Skills that cost points</h4>
          <ul className="mt-1 divide-y divide-slate-200">
            {work.skills.map((s) => (
              <li key={s.id} className="flex items-baseline justify-between gap-4 py-1.5">
                <span className="min-w-0 text-slate-900 [overflow-wrap:anywhere]">
                  {s.title}
                  {work.practice && s.finished && (
                    <span className="block font-medium text-accent-700">Practiced{s.earned && s.worth > 0 ? ` · +${pts(s.worth)} earned back` : ""}</span>
                  )}
                </span>
                <span className="shrink-0 font-semibold tabular-nums">&minus;{pointsWord(s.lost)}</span>
              </li>
            ))}
          </ul>
          {work.otherLost > 0 && (
            <p className="mt-1 text-slate-600">
              Another {pointsWord(work.otherLost)} {work.otherLost === 1 ? "was" : "were"} lost on questions that aren&rsquo;t tied to a skill.
            </p>
          )}
          {work.practice && readySkills(work.skills).length > 0 && <Practice work={work} periodTestId={periodTestId} w={w} canOpen={canOpen} />}
        </>
      )}
    </div>
  );
}

function Practice({ work, periodTestId, w, canOpen }: { work: MissedWork; periodTestId: string; w: GradeWords; canOpen: boolean }) {
  const ready = readySkills(work.skills);
  const toGo = skillsToGo(work.skills);
  const worth =
    work.share === 0 ? (
      `Doesn’t change ${w.your} grade.`
    ) : toGo.length === 0 ? null : !work.open ? (
      "The time to earn points back is over."
    ) : (
      <>
        Earns back up to {pointsWord(stillWorth(work.skills))}
        {work.until && (
          <>
            {" "}
            until <LocalTime value={work.until} weekday />
          </>
        )}
        .
      </>
    );
  if (w.observed) {
    return (
      <p className="mt-3 text-slate-700">
        {ready.length === 1 ? (toGo.length === 0 ? "Practiced since." : "Not practiced yet.") : `Practiced ${ready.length - toGo.length} of ${ready.length} skills so far.`} {worth}
      </p>
    );
  }
  if (work.busy) return <p className="mt-3 text-slate-700">Finish the attempt you&rsquo;ve started, then practice these skills.</p>;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      {canOpen && (
        <Link href={missedPracticePath(periodTestId)} className="btn btn-small btn-plain print:hidden">
          {toGo.length === 0 ? "Practice again" : work.skills.some((s) => s.started) ? "Keep practicing" : "Practice what you missed"}
        </Link>
      )}
      <span className="text-slate-600">{toGo.length === 0 ? `${practicedText(ready.length)}.` : worth}</span>
    </div>
  );
}
