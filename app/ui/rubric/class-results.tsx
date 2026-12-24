"use client";

import { useState } from "react";
import type { Rubric } from "@/lib/rubric";
import { rowResults, type Scored } from "@/lib/rubric-results";

const link = "font-medium text-brand-700 underline-offset-2 hover:underline";

/** How the class did on each row, for finding what to teach again. */
export function ClassRubricResults({ rubric, students, handedIn, gradeHref }: { rubric: Rubric; students: Scored[]; handedIn: number; gradeHref: (studentId: string) => string }) {
  const [open, setOpen] = useState<string | null>(null);
  const { graded, earlier, rows } = rowResults(rubric, students);
  const names = new Map(students.map((s) => [s.studentId, s.name]));
  if (graded === 0 || rows.length === 0) return null;
  const averages = rubric.scoring === "points";
  return (
    <section className="panel overflow-hidden" aria-labelledby="row-results" data-testid="row-results">
      <header className="bar px-4 py-2">
        <h3 id="row-results" className="text-lg font-bold">
          How the class did on each row
        </h3>
      </header>
      <p className="px-4 py-3 text-sm text-slate-700">
        {graded} of {handedIn} {handedIn === 1 ? "student" : "students"} graded{earlier > 0 && ` with this rubric. ${earlier} more kept a score from before it changed`}. Pick a number to see who.
      </p>
      <div className="overflow-x-auto border-t border-itemline">
        <table className="site-table w-full min-w-[34rem] text-sm">
          <thead>
            <tr>
              <th scope="col" className="w-[26%] px-3 py-2">Row</th>
              {averages && <th scope="col" className="w-[26%] px-3 py-2">Class average</th>}
              <th scope="col" className="px-3 py-2">Students at each level</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} data-testid="row-result">
                <th scope="row" className="px-3 py-2.5 align-top font-semibold">
                  {r.title}
                  {r.lowest && <span className="block text-sm font-semibold text-red-800">Lowest row</span>}
                </th>
                {averages && (
                  <td className="px-3 py-2.5 align-top">
                    {r.average === null ? (
                      "–"
                    ) : (
                      <span className="flex items-center gap-3">
                        <span className="block h-2.5 flex-1 overflow-hidden rounded-full border border-box bg-white" aria-hidden="true">
                          <span className="block h-full bg-accent-700" style={{ width: `${Math.min(100, r.average)}%` }} />
                        </span>
                        <span className="w-11 text-right font-semibold tabular-nums">{Math.round(r.average)}%</span>
                      </span>
                    )}
                  </td>
                )}
                <td className="px-3 py-2.5 align-top">
                  <ul className="flex flex-wrap gap-x-4 gap-y-1">
                    {r.levels.map((l, n) => {
                      const key = `${i}:${n}`;
                      return (
                        l.students.length > 0 && (
                          <li key={n}>
                            <button type="button" className={`-my-1.5 min-h-8 whitespace-nowrap ${link}`} aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>
                              {l.label}: <span className="tabular-nums">{l.students.length}</span>
                            </button>
                          </li>
                        )
                      );
                    })}
                  </ul>
                  {r.levels.map(
                    (l, n) =>
                      open === `${i}:${n}` && (
                        <ul key={n} className="mt-1 flex flex-wrap gap-x-4 gap-y-1 border-l-[3px] border-itemline pl-3" aria-label={`${r.title}, ${l.label}`}>
                          {l.students.map((s) => (
                            <li key={s}>
                              <a href={gradeHref(s)} className={link}>
                                {names.get(s)}
                              </a>
                            </li>
                          ))}
                        </ul>
                      ),
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
