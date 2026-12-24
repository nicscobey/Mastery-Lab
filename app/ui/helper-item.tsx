import Link from "next/link";
import { Card } from "@/app/ui/card";
import { secondaryButtonClass, smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { KindTag } from "@/app/ui/kind-tag";
import { LocalTime } from "@/app/ui/local-time";
import { PageTop } from "@/app/ui/page-top";
import { ToGradeCount } from "@/app/ui/to-grade-count";
import type { ClassContent } from "@/lib/class-content";
import { getWorkToGrade } from "@/lib/needs-grading-data";
import { classPath, classUnitsPath } from "@/lib/paths";

type Item = {
  kind: "practice" | "test" | "video" | "handin" | "resource";
  title: string;
  activityId: string;
  unitId: string | null;
  assignments: { id: string; periodId: string; opensAt: string; dueAt?: string | null; closesAt?: string | null; archived: boolean }[];
};

/**
 * A piece of work, for a helper (docs/co-teachers-design.md §4): when each of
 * their periods has it, and where its results and grading are. The teachers'
 * page for the same work is where it's made and changed.
 */
export async function HelperItem({
  content,
  item,
  previewHref,
  results,
  grade,
  live,
  children,
}: {
  content: ClassContent;
  item: Item;
  /** What a student sees, if there's a page for that. */
  previewHref?: string | null;
  /** A period's results. */
  results?: (periodId: string) => string;
  /** Where a period's work is graded. */
  grade?: (periodId: string) => string;
  /** The live view, while a period can take it. */
  live?: (periodId: string) => string;
  children?: React.ReactNode;
}) {
  const { course } = content;
  const now = new Date().getTime();
  const toGrade = (await getWorkToGrade()) ?? [];
  const unit = content.units.find((u) => u.id === item.unitId);
  const rows = content.periods
    .filter((p) => !p.archived)
    .map((p) => ({ period: p, a: item.assignments.find((x) => x.periodId === p.id && !x.archived) ?? null, waiting: toGrade.find((r) => r.activityId === item.activityId && r.periodId === p.id)?.waiting ?? 0 }));
  return (
    <>
      <PageTop>
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
          <Link href={classPath(course.id)} className="font-medium hover:text-slate-900">
            {course.name}
          </Link>
          <span aria-hidden>/</span>
          <Link href={classUnitsPath(course.id)} className="font-medium hover:text-slate-900">
            {unit?.title ?? "No unit"}
          </Link>
          <span aria-hidden>/</span>
          <span className="text-slate-900">{item.title}</span>
        </nav>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <KindTag kind={item.kind} />
            <h1 className="page-title">{item.title}</h1>
          </div>
          {previewHref && (
            <Link href={previewHref} className={secondaryButtonClass}>
              See what students get
            </Link>
          )}
        </div>
      </PageTop>
      <div className="mt-6 space-y-6">
        {item.kind !== "resource" && (
          <Card title="Your periods">
            {rows.length === 0 && <p className="px-5 py-4 text-sm text-slate-600">None of your periods are open.</p>}
            <ul className="divide-y divide-slate-200" data-testid="helper-periods">
              {rows.map(({ period: p, a, waiting }) => {
                const opened = a !== null && Date.parse(a.opensAt) <= now;
                const ends = a ? (a.closesAt ?? a.dueAt ?? null) : null;
                const closed = Boolean(a?.closesAt && Date.parse(a.closesAt) <= now);
                return (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 text-sm">
                    <div>
                      <p className="font-semibold text-slate-900">{p.label}</p>
                      <p className="text-slate-600">
                        {a === null ? (
                          "Doesn’t have this"
                        ) : (
                          <>
                            {opened ? "Opened" : "Opens"} <LocalTime value={a.opensAt} />
                            {ends && (
                              <>
                                {" "}
                                · {a.closesAt ? (closed ? "Closed" : "Closes") : "Due"} <LocalTime value={ends} />
                              </>
                            )}
                          </>
                        )}
                      </p>
                    </div>
                    {a && (
                      <div className="flex flex-wrap items-center gap-2">
                        {live && opened && !closed && (
                          <Link href={live(p.id)} className={smallSecondaryButtonClass} aria-label={`Watch it live, ${p.label}`}>
                            Watch it live
                          </Link>
                        )}
                        {results && (
                          <Link href={results(p.id)} className={smallSecondaryButtonClass} aria-label={`Results, ${p.label}`}>
                            Results
                          </Link>
                        )}
                        {grade && (waiting > 0 || !results) && (
                          <Link href={grade(p.id)} className={waiting > 0 ? smallPrimaryButtonClass : smallSecondaryButtonClass} aria-label={`Grade, ${p.label}`}>
                            Grade
                            {waiting > 0 && <ToGradeCount count={waiting} />}
                          </Link>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
        {children}
      </div>
    </>
  );
}
