"use client";

import Link from "next/link";
import { useState } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { AttentionNotes } from "@/app/ui/attention-notes";
import { inputClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { ProgressBar } from "@/app/ui/progress-bar";
import { shortPeriod } from "@/lib/class-units";
import { restoreToPeriod } from "@/lib/student-actions";
import { extraTimeLabel, relativeDay, skillsProficientLabel } from "@/lib/student-labels";
import type { RosterRow } from "@/lib/students";

/**
 * The Students tab's roster: search, one row per student (needs attention
 * first, highlighted, with the reason in words), and removed students behind
 * "Show removed (N)".
 */
export function StudentsRoster({
  courseId,
  rows,
  removed,
  unitTitle,
  studentHref,
  emptyText,
}: {
  courseId: string;
  rows: RosterRow[];
  removed: RosterRow[];
  /** The current unit, for the skills column; null without one. */
  unitTitle: string | null;
  /** Each student's page, keyed by student id (keeps the period you picked). */
  studentHref: Record<string, string>;
  emptyText: string;
}) {
  const [query, setQuery] = useState("");
  const [showRemoved, setShowRemoved] = useState(false);
  const inBrowser = useInBrowser();
  const now = new Date();
  const q = query.trim().toLowerCase();
  const shown = q ? rows.filter((r) => r.name.toLowerCase().includes(q) || (r.email ?? "").includes(q)) : rows;
  const shownRemoved = q ? removed.filter((r) => r.name.toLowerCase().includes(q)) : removed;

  return (
    <section aria-labelledby="roster" className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xs">
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <h2 id="roster" className="text-base font-semibold text-slate-900">
          Students
        </h2>
        <label className="block w-60">
          <span className="sr-only">Search students</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search students"
            className={`${inputClass} mt-0`}
          />
        </label>
      </header>

      {rows.length === 0 ? (
        <p className="border-t border-slate-100 px-5 py-6 text-sm text-slate-500">{emptyText}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[54rem] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-5 py-2.5">Student</th>
                <th scope="col" className="px-3 py-2.5">Period</th>
                <th scope="col" className="px-3 py-2.5">Last active</th>
                <th scope="col" className="px-3 py-2.5">{unitTitle ? `${unitTitle} skills` : "Current unit skills"}</th>
                <th scope="col" className="px-3 py-2.5">Extra time</th>
                <th scope="col" className="px-3 py-2.5">
                  Practice days <span className="font-normal normal-case">(7)</span>
                </th>
                <th scope="col" className="px-3 py-2.5">
                  Stars <span className="font-normal normal-case">(7)</span>
                </th>
                <th scope="col" className="px-5 py-2.5">Needs attention</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const flagged = r.attention.length > 0;
                return (
                  <tr key={`${r.studentId}:${r.periodId}`} className={`border-t border-slate-100 ${flagged ? "bg-amber-50/60" : ""}`}>
                    {/* Named by the student alone (their email is below it, for reading and search). */}
                    <th scope="row" aria-label={r.name} className="min-w-56 px-5 py-3 font-semibold">
                      <Link href={studentHref[r.studentId]} className="text-slate-900 hover:text-brand-700">
                        {r.name}
                      </Link>
                      {r.email && (
                        <span className="block text-xs font-normal wrap-anywhere text-slate-500" data-testid="roster-email">
                          {r.email}
                        </span>
                      )}
                    </th>
                    <td className="px-3 py-3 text-slate-700">{shortPeriod(r.periodLabel)}</td>
                    <td className="px-3 py-3 text-slate-700">{inBrowser ? relativeDay(r.lastActiveAt, now) : "…"}</td>
                    <td className="px-3 py-3">
                      {r.unitSkills === null ? (
                        <span className="text-slate-500">No current unit</span>
                      ) : r.unitSkills.total === 0 ? (
                        <span className="text-slate-500">No skills yet</span>
                      ) : (
                        <div className="w-36 space-y-1">
                          <ProgressBar
                            value={(r.unitSkills.proficient / r.unitSkills.total) * 100}
                            label={`${r.name}: ${skillsProficientLabel(r.unitSkills.proficient, r.unitSkills.total)}`}
                          />
                          <p className="text-xs text-slate-600">{skillsProficientLabel(r.unitSkills.proficient, r.unitSkills.total)}</p>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-slate-700">{extraTimeLabel(r.extraTime) ?? <span className="text-slate-400">—</span>}</td>
                    <td className="px-3 py-3 text-slate-700 tabular-nums" data-testid="practice-days-7">
                      {r.week ? r.week.days : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-3 py-3 text-slate-700 tabular-nums" data-testid="stars-7">
                      {r.week ? r.week.stars : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-5 py-3">
                      {flagged ? (
                        <span className="font-medium text-amber-900">
                          <AttentionNotes notes={r.attention} />
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {shown.length === 0 && (
                <tr className="border-t border-slate-100">
                  <td colSpan={8} className="px-5 py-4 text-slate-500">
                    No students match &ldquo;{query.trim()}&rdquo;.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {removed.length > 0 && (
        <div className="border-t border-slate-100 px-5 py-3 text-sm">
          <button
            type="button"
            aria-expanded={showRemoved}
            onClick={() => setShowRemoved((v) => !v)}
            className="font-medium text-slate-600 hover:text-slate-900"
          >
            {showRemoved ? "Hide removed" : `Show removed (${removed.length})`}
          </button>
          {showRemoved && (
            <ul aria-label="Removed students" className="mt-2 divide-y divide-slate-100">
              {shownRemoved.map((r) => (
                <li key={`${r.studentId}:${r.periodId}`} className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <span>
                    <Link href={studentHref[r.studentId]} className="font-medium text-slate-700 hover:text-brand-700">
                      {r.name}
                    </Link>
                    <span className="text-slate-500"> · removed from {r.periodLabel}</span>
                  </span>
                  <ActionButton
                    action={() => restoreToPeriod(courseId, r.periodId, r.studentId)}
                    label="Add back"
                    pendingLabel="Adding back…"
                    tone="primary"
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
