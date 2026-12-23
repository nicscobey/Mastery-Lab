import Link from "next/link";
import { Card } from "@/app/ui/card";
import { KindIcon } from "@/app/ui/kind-tag";
import { LocalTime } from "@/app/ui/local-time";
import { RelativeDay } from "@/app/ui/relative-day";
import { ToGradeCount } from "@/app/ui/to-grade-count";
import { toGradeItems, waitingIn, type ToGradeItem, type ToGradeRow } from "@/lib/needs-grading";
import { graderPath, handInPath, testGradePath, testPath } from "@/lib/paths";

const SHOWN = 6;

/**
 * Handed-in work waiting for a score, the longest waiting first, with a button
 * for each period that opens the first student still to grade. `rows` null: it
 * couldn't be read. `inClass`: on a class's own page, so its name isn't repeated.
 */
export function NeedsGrading({
  rows,
  inClass = false,
  gradesHref,
  className,
}: {
  rows: ToGradeRow[] | null;
  inClass?: boolean;
  gradesHref?: string;
  className?: string;
}) {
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
          <p className="px-5 py-4 text-sm text-slate-700">Couldn&rsquo;t check for work to grade. Refresh the page to try again.</p>
        ) : items.length === 0 ? (
          <p className="px-5 py-4 text-sm text-slate-500">Nothing to grade right now. Hand-ins, and typed or paper answers on quizzes and tests, show here.</p>
        ) : (
          <>
            <Items items={items.slice(0, SHOWN)} inClass={inClass} />
            {more.length > 0 && (
              <details className="border-t border-slate-100">
                <summary className="flex min-h-11 cursor-pointer items-center px-5 text-sm font-semibold text-brand-700 underline underline-offset-4">
                  {more.length} more to grade
                </summary>
                <Items items={more} inClass={inClass} />
              </details>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

function Items({ items, inClass }: { items: ToGradeItem[]; inClass: boolean }) {
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((i) => (
        <li key={i.key} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-5 py-3 text-sm" data-testid="to-grade-item">
          <div className="flex min-w-0 flex-1 basis-64 gap-3">
            <span className="pt-0.5 text-navy">
              <KindIcon kind={i.assessmentId ? "test" : "handin"} />
            </span>
            <div className="min-w-0">
              <Link href={i.assessmentId ? testPath(i.courseId, i.assessmentId) : handInPath(i.courseId, i.handInId!, "results")} className="font-semibold text-slate-900 underline underline-offset-4 hover:text-brand-700">
                {i.title}
              </Link>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-600">
                <span>
                  {!inClass && `${i.courseName} · `}
                  Waiting since <LocalTime value={i.oldestAt} monthDay />{" "}
                  <span className="whitespace-nowrap">
                    (<RelativeDay value={i.oldestAt} lowercase />)
                  </span>
                </span>
                {i.late > 0 && <span className="rounded-md bg-late px-1.5 text-xs font-semibold text-lateink ring-1 ring-lateink ring-inset">{i.late} late</span>}
                {i.again > 0 && (
                  <span className="rounded-md bg-white px-1.5 text-xs font-semibold text-slate-900 ring-1 ring-box ring-inset">{i.again} handed in again</span>
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {i.periods.map((p) => (
              <Link key={p.id} href={i.assessmentId ? testGradePath(i.courseId, i.assessmentId, p.id) : graderPath(i.courseId, i.handInId!, p.id)} className="btn btn-plain btn-small">
                Grade {p.label}
                <ToGradeCount count={p.waiting} />
              </Link>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}
