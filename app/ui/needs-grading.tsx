import Link from "next/link";
import { Card } from "@/app/ui/card";
import { DismissItem, PutBackButton } from "@/app/ui/home/dismiss";
import { KindIcon } from "@/app/ui/kind-tag";
import { Waiting } from "@/app/ui/home/times";
import { ToGradeCount } from "@/app/ui/to-grade-count";
import { periodNames } from "@/lib/class-overview";
import { toGradeItems, waitingIn, type ToGradeItem, type ToGradeRow } from "@/lib/needs-grading";
import { gradeItemPath, handInPath, labActivityPath, testPath, typeScoresPath } from "@/lib/paths";
import type { GradingRow } from "@/lib/teacher-home-data";

const SHOWN = 6;

/**
 * A class's own work waiting for a score, on its Dashboard: the longest
 * waiting first. `rows` null: it couldn't be read.
 */
export function NeedsGrading({ rows, gradesHref, className }: { rows: ToGradeRow[] | null; gradesHref?: string; className?: string }) {
  const items = toGradeItems(rows ?? []);
  const more = items.slice(SHOWN);
  return (
    <div data-testid="needs-grading" className={className}>
      <Card
        title="Needs grading"
        count={<ToGradeCount count={waitingIn(rows ?? [])} />}
        description={items.length > 0 ? "Handed-in work waiting for a score, oldest first." : undefined}
        action={
          gradesHref && items.length > 0 ? (
            <Link href={gradesHref} className="text-sm font-semibold text-navy underline underline-offset-4">
              See them in Grades
            </Link>
          ) : undefined
        }
      >
        {rows === null ? (
          <p className="px-5 py-4 text-sm text-slate-700">{COULD_NOT_CHECK}</p>
        ) : items.length === 0 ? (
          <p className="px-5 py-4 text-sm text-slate-500">Nothing to grade right now. Hand-ins, typed or paper answers on quizzes and tests, and proofs from investigation labs show here.</p>
        ) : (
          <>
            <GradeRows items={items.slice(0, SHOWN)} inClass />
            {more.length > 0 && (
              <details className="border-t border-slate-100">
                <summary className="flex min-h-11 cursor-pointer items-center px-5 text-sm font-semibold text-brand-700 underline underline-offset-4">
                  {more.length} more to grade
                </summary>
                <GradeRows items={more} inClass />
              </details>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

export const COULD_NOT_CHECK = "Couldn\u2019t check for work to grade. Refresh the page to try again.";

/** A row for each item, with one Grade button for all its periods. `inClass`: the class's name isn't repeated, and nothing can be dismissed. */
export function GradeRows({ items, inClass = false }: { items: (ToGradeItem | GradingRow)[]; inClass?: boolean }) {
  return (
    <ul className="divide-y divide-slate-200 text-sm">
      {items.map((i) => (
        <li key={i.key} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3" data-testid="to-grade-item">
          <div className="flex min-w-0 flex-1 basis-64 gap-3">
            <span className="pt-0.5 text-navy">
              <KindIcon kind={i.labId ? "lab" : i.assessmentId ? "test" : "handin"} />
            </span>
            <div className="min-w-0">
              <Link href={i.labId ? labActivityPath(i.courseId, i.key) : i.assessmentId ? testPath(i.courseId, i.assessmentId) : handInPath(i.courseId, i.handInId!, "results")} className="font-semibold text-slate-900 underline underline-offset-2 hover:text-brand-700">
                {i.title}
              </Link>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-600">
                <span>
                  {!inClass && `${i.courseName}, `}
                  {periodNames(i.periods.map((p) => p.label))} · <Waiting since={i.oldestAt} />
                </span>
                {i.late > 0 && <span className="rounded-md bg-late px-1.5 text-xs font-semibold text-lateink ring-1 ring-lateink ring-inset">{i.late} late</span>}
                {i.again > 0 && (
                  <span className="rounded-md bg-white px-1.5 text-xs font-semibold text-slate-900 ring-1 ring-box ring-inset">{i.again} handed in again</span>
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 max-sm:ml-8">
            {i.waiting > i.papers && (
              <Link href={gradeItemPath(i)} className="btn btn-plain btn-small" aria-label={`${i.labId ? "Read the proofs from" : "Grade"} ${i.title}, ${i.waiting - i.papers} waiting`}>
                {i.labId ? "Read" : "Grade"}
                <ToGradeCount count={i.waiting - i.papers} />
              </Link>
            )}
            {i.papers > 0 && (
              <Link href={typeScoresPath(i)} className="btn btn-plain btn-small" aria-label={`Type scores for ${i.title}, ${i.papers} ${i.papers === 1 ? "paper" : "papers"} waiting`}>
                Type scores
                <ToGradeCount count={i.papers} />
              </Link>
            )}
            {!inClass && ("dismissedId" in i && i.dismissedId ? <PutBackButton id={i.dismissedId} name={i.title} /> : <DismissItem kind="grading" id={i.key} name={i.title} />)}
          </div>
        </li>
      ))}
    </ul>
  );
}
