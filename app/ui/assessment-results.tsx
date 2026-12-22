import Link from "next/link";
import { ActionButton } from "@/app/ui/action-button";
import { ShiftDates } from "@/app/ui/assessment-after";
import { GoToTab } from "@/app/ui/assessment-shell";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { duplicateAssessment } from "@/lib/assessment-actions";
import { NEXT_STEP_LABELS, periodStage, STAGE_LABELS, studentsBar, type PeriodStage, type StageInput } from "@/lib/assessment-page";
import { testLivePath, testResultsPath } from "@/lib/paths";
import { releaseTestResults } from "@/lib/test-actions";
import { releaseConfirmText } from "@/lib/test-rules";

// The assessment page after assigning (docs/one-page-builder-design.md §6):
// "Periods & results", one row per period with where it is, its students and
// its next step as the main button, and the Questions card once locked.

export type ResultsRow = StageInput & {
  id: string;
  periodId: string;
  label: string;
  dueAt: string | null;
  showAnswers: boolean;
};

const STAGE_TONE: Record<PeriodStage, string> = {
  archived: "text-slate-600",
  not_open: "text-amber-700",
  live: "text-red-700",
  open: "text-slate-700",
  closed: "text-slate-700",
  released: "text-emerald-700",
};

export function PeriodsResults({
  courseId,
  testId,
  rows,
  now,
  canAssignMore,
  canShift,
  calendar,
  archived,
}: {
  courseId: string;
  testId: string;
  rows: ResultsRow[];
  now: number;
  canAssignMore: boolean;
  /** A period hasn't closed yet. */
  canShift: boolean;
  /** A period follows the school calendar. */
  calendar: boolean;
  archived: boolean;
}) {
  return (
    <section aria-labelledby="results-heading" className="rounded-xl border border-slate-300 bg-white" data-testid="periods-results">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 px-5 py-3">
        <h2 id="results-heading" className="text-base font-semibold text-slate-900">
          Periods &amp; results
        </h2>
        <span className="text-sm text-slate-600">Each row is one period. Its main button changes as the assessment moves along.</span>
      </div>
      <div className="overflow-x-auto px-5">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-600">
              <th scope="col" className="py-2 pr-2 font-semibold">Period</th>
              <th scope="col" className="px-2 py-2 font-semibold">When</th>
              <th scope="col" className="w-1/3 px-2 py-2 font-semibold">Students</th>
              <th scope="col" className="py-2 pl-2 text-right font-semibold">Next step</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const { stage, next, primary } = periodStage(r, now);
              const bar = studentsBar(r.counts);
              const main = primary ? primaryButtonClass : secondaryButtonClass;
              return (
                <tr key={r.id} className="border-t border-slate-100 align-middle" data-testid="results-row" data-period-test-id={r.id}>
                  <td className="py-3 pr-2">
                    <span className="block font-semibold text-slate-900">{r.label}</span>
                    <span className={`text-xs font-semibold ${STAGE_TONE[stage]}`} data-testid="results-stage">
                      {stage === "not_open" ? (
                        <>
                          Opens <LocalTime value={r.opensAt} monthDay />
                        </>
                      ) : (
                        STAGE_LABELS[stage]
                      )}
                    </span>
                  </td>
                  <td className="px-2 py-3 text-slate-700">
                    {r.dueAt ? (
                      <>
                        Due <LocalTime value={r.dueAt} />
                      </>
                    ) : r.closesAt ? (
                      <>
                        Closed <LocalTime value={r.closesAt} />
                      </>
                    ) : (
                      "Open until you close it"
                    )}
                  </td>
                  <td className="px-2 py-3">
                    <div className="flex h-2 overflow-hidden rounded-full bg-slate-200" aria-hidden>
                      <span className="bg-emerald-600" style={{ width: `${bar.submitted}%` }} />
                      <span className="bg-brand-400" style={{ width: `${bar.inProgress}%` }} />
                    </div>
                    <span className="text-xs text-slate-600" data-testid="results-counts">
                      {bar.text}
                    </span>
                    {next !== "results" && r.counts.inProgress + r.counts.submitted + r.counts.missing > 0 && (
                      <>
                        {" · "}
                        <Link href={testResultsPath(courseId, testId, r.periodId)} className="text-xs font-medium text-brand-700 underline hover:text-brand-800">
                          Results
                        </Link>
                      </>
                    )}
                  </td>
                  <td className="py-3 pl-2 text-right">
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {next === "settings" && (
                        <a href={`#period-${r.id}`} className={main} data-testid="next-step">
                          {NEXT_STEP_LABELS.settings}
                        </a>
                      )}
                      {next === "live" && (
                        <Link href={testLivePath(courseId, testId, r.periodId)} className={main} data-testid="open-live-view">
                          {NEXT_STEP_LABELS.live}
                        </Link>
                      )}
                      {next === "release" && (
                        <span className="rounded-lg border border-brand-600 bg-brand-50" data-testid="next-step">
                          <ActionButton
                            action={releaseTestResults.bind(null, courseId, r.id)}
                            label={NEXT_STEP_LABELS.release}
                            pendingLabel="Releasing…"
                            tone="primary"
                            confirmMessage={releaseConfirmText(r.label, "assessment", r.showAnswers, r.stillTaking)}
                          />
                        </span>
                      )}
                      {next === "results" && (
                        <Link href={testResultsPath(courseId, testId, r.periodId)} className={main} data-testid="next-step">
                          {NEXT_STEP_LABELS.results}
                        </Link>
                      )}
                      {!r.archived && !archived && (
                        <a href={`#period-${r.id}`} className={secondaryButtonClass} data-testid="edit-dates">
                          Edit dates
                        </a>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!archived && (canAssignMore || canShift) && (
        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-5 py-3">
          {canAssignMore && (
            <a href="#assign-planner" className={secondaryButtonClass} data-testid="assign-another">
              + Assign to another period
            </a>
          )}
          {canShift && <ShiftDates courseId={courseId} testId={testId} calendar={calendar} />}
        </div>
      )}
    </section>
  );
}

/** Once students have started: the questions are fixed; view them or make an editable copy. */
export function LockedQuestionsCard({ courseId, testId, summary }: { courseId: string; testId: string; summary: string }) {
  return (
    <section className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-300 bg-white px-5 py-4" data-testid="locked-questions">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-slate-500" aria-hidden>
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
      <div className="min-w-0 flex-1 basis-80">
        <h2 className="text-sm font-semibold text-slate-900">Questions · {summary}</h2>
        <p className="text-sm text-slate-600">
          Locked: students have started, so the questions, points and time limit can&rsquo;t change. Dates and score release still can.
        </p>
      </div>
      <GoToTab tab="questions" className={secondaryButtonClass}>
        View questions
      </GoToTab>
      <ActionButton action={duplicateAssessment.bind(null, courseId, testId)} label="Duplicate to edit" pendingLabel="Duplicating…" tone="primary" />
    </section>
  );
}
