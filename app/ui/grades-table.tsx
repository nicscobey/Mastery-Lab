import Link from "next/link";
import { Fragment } from "react";
import { LocalTime } from "@/app/ui/local-time";
import { gradeText } from "@/lib/class-grade";
import { shortPeriod } from "@/lib/class-units";
import { cellText, percent, type GradeCell } from "@/lib/grades";
import { extraCreditText } from "@/lib/star-extra-credit";
import type { ClassGrades } from "@/lib/grades-data";
import { reportHref } from "@/lib/labs/registry";
import { graderPath, labActivityPath, practiceStudentPath, studentPath, testPaperPath, testResultsPath, videoPath } from "@/lib/paths";
import { KindTag } from "@/app/ui/kind-tag";
import { AcceptLateWork } from "@/app/ui/lab-assignment-forms";

/**
 * The gradebook (docs/redesign-phase-5-plan.md §1): one row per student, one
 * column per practice or lab (phase 7) in unit order, the unit average, and a period average
 * row. Every cell is words or a number, so nothing is told by color alone.
 */
export function GradesTable({ grades, courseId }: { grades: ClassGrades; courseId: string }) {
  const { columns, extraCredit, groups, averages, selected } = grades;
  // All units: the class grade is the one number (docs/class-grade-design.md).
  const unitAverage = grades.unit !== "all";
  const span = columns.length + extraCredit.length + (unitAverage ? 3 : 2);

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-300 bg-white shadow-xs">
      <table className="min-w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-left align-bottom">
            <th scope="col" className="sticky left-0 z-10 min-w-44 bg-slate-50 px-4 py-3 font-semibold text-slate-700">
              Student
            </th>
            <th scope="col" className="min-w-32 border-r border-slate-200 px-3 py-3 font-normal" data-testid="class-grade-column">
              <span className="block font-semibold text-slate-900">Class grade</span>
              <span className="block text-xs text-slate-500">All units, work past due.</span>
            </th>
            {columns.map((c) => (
              <th key={c.activityId} scope="col" className="min-w-36 px-3 py-3 font-normal" data-testid="grades-column">
                <KindTag kind={c.kind} testKind={c.testKind} />
                <span className="mt-1 block font-semibold text-slate-900">{c.title}</span>
                <span className="block text-xs text-slate-500">
                  {c.due.kind === "none" ? (
                    "No grade"
                  ) : c.due.kind === "vary" ? (
                    "due dates vary"
                  ) : c.due.kind === "date" ? (
                    <>
                      {c.kind === "test" ? "closes" : "due"} <LocalTime value={c.due.dueAt} monthDay />
                    </>
                  ) : null}
                </span>
              </th>
            ))}
            {extraCredit.map((x) => (
              <th key={x.id} scope="col" className="min-w-36 px-3 py-3 font-normal" data-testid="grades-extra-column">
                <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">Extra credit</span>
                <span className="mt-1 block font-semibold text-slate-900">{x.title}</span>
                <span className="block text-xs text-slate-500">
                  {x.categoryName} · up to {Number(x.possible.toFixed(2))} points
                </span>
              </th>
            ))}
            {unitAverage && (
              <th scope="col" className="min-w-36 border-l border-slate-200 px-3 py-3 font-normal">
                <span className="block font-semibold text-slate-900">Unit average</span>
                <span className="block text-xs text-slate-500">Averages work that&rsquo;s past due.</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {groups.map((g, gi) => (
            <Fragment key={g.period.id}>
              {!selected && (
                <tr className="border-b border-slate-200 bg-slate-50/60">
                  <th scope="rowgroup" colSpan={span} className="sticky left-0 px-4 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {g.period.label}
                  </th>
                </tr>
              )}
              {g.rows.length === 0 && (
                <tr className="border-b border-slate-100">
                  <td colSpan={span} className="px-4 py-4 text-slate-500">
                    No students in {g.period.label} yet.
                  </td>
                </tr>
              )}
              {g.rows.map((r) => (
                <tr key={`${g.period.id}:${r.studentId}`} className="border-b border-slate-100" data-testid="grades-row">
                  <th scope="row" className="sticky left-0 z-10 bg-white px-4 py-2.5 text-left font-medium">
                    <Link
                      href={studentPath(courseId, r.studentId, { period: selected?.id })}
                      className="text-slate-900 hover:text-brand-700"
                    >
                      {r.name}
                    </Link>
                  </th>
                  <td className="border-r border-slate-200 px-1.5 py-1" data-testid="class-grade">
                    <Link
                      href={`${studentPath(courseId, r.studentId, { period: selected?.id })}#class-grade`}
                      aria-label={`${r.name}: class grade ${r.classGrade === null ? "not yet" : gradeText(r.classGrade)}, how it's worked out`}
                      className="block rounded-md px-1.5 py-1.5 font-semibold tabular-nums text-slate-900 hover:ring-1 hover:ring-brand-300"
                    >
                      {r.classGrade === null ? <span className="font-normal text-slate-500">None yet</span> : gradeText(r.classGrade)}
                      {r.studentSees !== undefined && (
                        <span className="block text-xs font-normal text-slate-500">
                          {r.studentSees === null ? "Student sees none yet" : `Student sees ${gradeText(r.studentSees)}`}
                        </span>
                      )}
                    </Link>
                  </td>
                  {r.cells.map((cell, i) => (
                    <Cell
                      key={columns[i].activityId}
                      cell={cell}
                      href={cellHref(courseId, columns[i], cell, r.studentId)}
                      accept={cell?.kind === "lab" && cell.status === "late" ? { courseId, studentId: r.studentId, name: r.name } : null}
                    />
                  ))}
                  {extraCredit.map((x, i) => (
                    <td key={x.id} className="px-3 py-2.5 tabular-nums text-slate-800" data-testid="grades-extra">
                      {extraCreditText(r.extra[i] ?? 0, x.possible)}
                    </td>
                  ))}
                  {unitAverage && (
                    <td className="border-l border-slate-200 px-3 py-2.5 font-semibold tabular-nums text-slate-900" data-testid="grades-average">
                      {r.average === null ? <span className="font-normal text-slate-500">Not due yet</span> : percent(r.average)}
                    </td>
                  )}
                </tr>
              ))}
              {averages[gi] && <AverageRow average={averages[gi]} columns={columns} extra={extraCredit.length} unitAverage={unitAverage} />}
            </Fragment>
          ))}
        </tbody>
        {averages.length > groups.length && (
          <tfoot>
            <AverageRow average={averages[averages.length - 1]} columns={columns} extra={extraCredit.length} unitAverage={unitAverage} />
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** Practice: the student's work in that period. Labs: the report that counts, else the lab's period results. Tests: the paper, else the period's results. */
function cellHref(courseId: string, column: ClassGrades["columns"][number], cell: GradeCell | null, studentId: string): string | null {
  if (!cell) return null;
  if (cell.kind === "practice" && cell.reviewId) return practiceStudentPath(courseId, cell.reviewId, cell.periodId, studentId);
  if (cell.kind === "lab" && column.labId) {
    return cell.reportAttemptId ? reportHref(column.labId, cell.reportAttemptId) : labActivityPath(courseId, column.activityId, cell.periodId);
  }
  if (cell.kind === "video" && column.videoId) return videoPath(courseId, column.videoId, "results");
  if (cell.kind === "handin" && column.handInId) return graderPath(courseId, column.handInId, cell.periodId, studentId);
  if (cell.kind === "test" && column.testId) {
    return cell.testAttemptId ? testPaperPath(courseId, column.testId, cell.testAttemptId) : testResultsPath(courseId, column.testId, cell.periodId);
  }
  return null;
}

/** A period's average row (at the end of its group), or All periods (at the bottom). */
function AverageRow({
  average: a,
  columns,
  extra,
  unitAverage,
}: {
  average: ClassGrades["averages"][number];
  columns: ClassGrades["columns"];
  extra: number;
  unitAverage: boolean;
}) {
  return (
    <tr className="border-t border-slate-200 bg-slate-50 align-top" data-testid="grades-period-average">
      <th scope="row" className="sticky left-0 z-10 bg-slate-50 px-4 py-2.5 text-left font-semibold text-slate-700">
        {a.label === "All periods" ? "All periods" : `${shortPeriod(a.label)} average`}
      </th>
      <td className="border-r border-slate-200 px-3 py-2.5 font-semibold tabular-nums text-slate-900" data-testid="class-grade-average">
        {a.classGrade === null ? <span className="font-normal text-slate-500">None yet</span> : gradeText(a.classGrade)}
      </td>
      {a.columns.map((c, i) => (
        <td key={columns[i].activityId} className="px-3 py-2.5">
          <span className="block font-semibold tabular-nums text-slate-900">
            {c.average === null ? <span className="font-normal text-slate-500">Not due yet</span> : percent(c.average)}
          </span>
          {c.of > 0 && (
            <span className="block text-xs text-slate-500">
              {columns[i].kind === "lab" || columns[i].kind === "handin"
                ? `${c.handedIn} of ${c.of} handed in`
                : columns[i].kind === "test"
                  ? `${c.submitted} of ${c.of} submitted`
                  : columns[i].kind === "video"
                    ? `${c.finished} of ${c.of} finished`
                    : `${c.proficient} of ${c.of} proficient`}
            </span>
          )}
        </td>
      ))}
      {/* Extra credit isn't averaged. */}
      {Array.from({ length: extra }, (_, i) => (
        <td key={`extra-${i}`} className="px-3 py-2.5" />
      ))}
      {unitAverage && (
        <td className="border-l border-slate-200 px-3 py-2.5 font-semibold tabular-nums text-slate-900">
          {a.average === null ? <span className="font-normal text-slate-500">Not due yet</span> : percent(a.average)}
        </td>
      )}
    </tr>
  );
}

function Cell({
  cell,
  href,
  accept,
}: {
  cell: GradeCell | null;
  href: string | null;
  /** A Late lab: "Accept late work" under it. */
  accept: { courseId: string; studentId: string; name: string } | null;
}) {
  const { main, late } = cellText(cell);
  if (!cell || !href) {
    return (
      <td className="px-3 py-2.5 text-slate-400" title="Not assigned, or not in the period then" data-testid="grades-cell">
        —
      </td>
    );
  }
  const tone =
    cell.status === "missing"
      ? "bg-red-50 font-semibold text-red-800"
      : cell.status === "late"
        ? "bg-amber-50 font-semibold text-amber-900"
        : cell.status === "graded" || cell.status === "complete" || cell.status === "submitted"
        ? "font-semibold text-slate-900"
        : cell.status === "proficient" || cell.status === "handed_in"
          ? "text-accent-700"
          : "text-slate-600";
  return (
    <td className="px-1.5 py-1" data-testid="grades-cell">
      <Link href={href} className={`block rounded-md px-1.5 py-1.5 tabular-nums hover:ring-1 hover:ring-brand-300 ${tone}`}>
        {main}
        {late && <span className="block text-xs font-medium text-amber-800">{late}</span>}
        {cell.toGrade && (cell.status === "graded" || cell.status === "late") && (
          <span className="block text-xs font-medium text-brand-700">New version to grade</span>
        )}
      </Link>
      {accept && cell.kind === "lab" && (
        <div className="px-1.5">
          <AcceptLateWork courseId={accept.courseId} labAssignmentId={cell.assignmentId} studentId={accept.studentId} name={accept.name} />
        </div>
      )}
    </td>
  );
}
