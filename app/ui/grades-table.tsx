import { savedText } from "@/lib/semester-close";
import { termName } from "@/lib/semesters";
import Link from "next/link";
import { Fragment } from "react";
import { LocalTime } from "@/app/ui/local-time";
import { gradeText } from "@/lib/class-grade";
import { shortPeriod } from "@/lib/class-units";
import { cellText, percent, scoreText, type GradeCell, type ShownAs } from "@/lib/grades";
import { extraCreditText } from "@/lib/star-extra-credit";
import type { ClassGrades } from "@/lib/grades-data";
import { reportHref } from "@/lib/labs/registry";
import { graderPath, handInPath, labActivityPath, practicePath, practiceStudentPath, studentPath, testPaperPath, testPath, testResultsPath, videoPath } from "@/lib/paths";
import { ItemGradeView } from "@/app/ui/grade-view-controls";
import { GradesScroll } from "@/app/ui/grades-scroll";
import { KindTag } from "@/app/ui/kind-tag";
import { AcceptLateWork } from "@/app/ui/lab-assignment-forms";
import { ExcusableCell } from "@/app/ui/excuse-work";

/**
 * The gradebook (docs/redesign-phase-5-plan.md §1): one row per student, one
 * column per practice or lab (phase 7) in unit order, and the unit average.
 * Each period starts with a navy bar holding its averages; the headings, the
 * bar and the names stay in view while the rest scrolls. Every cell is words or a number, so nothing is told by color alone.
 */
export function GradesTable({ grades, courseId }: { grades: ClassGrades; courseId: string }) {
  const { columns, extraCredit, groups, averages, selected } = grades;
  // All units: the class grade is the one number (docs/class-grade-design.md).
  const unitAverage = grades.unit !== "all";
  const span = columns.length + extraCredit.length + (unitAverage ? 3 : 2);

  return (
    <GradesScroll>
      <table className="grades-table">
        <thead>
          <tr>
            <th scope="col" className="grades-name font-semibold">
              Student
            </th>
            <th scope="col" className="grades-total" data-testid="class-grade-column">
              <span className="block font-semibold">{grades.semester ? `${termName(grades.semester)} grade` : "Class grade"}</span>
              <span className="grades-note">All units, scores you&rsquo;ve shared.</span>
            </th>
            {columns.map((c) => (
              <th key={c.activityId} scope="col" className="min-w-36 sideways:min-w-32" data-testid="grades-column">
                <KindTag kind={c.kind} testKind={c.testKind} />
                <Link href={itemHref(courseId, c)} className="mt-1 block font-semibold underline underline-offset-2 hover:decoration-2">
                  {c.title}
                </Link>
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
                {(c.graded || c.kind === "test") && <ItemGradeView courseId={courseId} activityId={c.activityId} title={c.title} view={c.view} />}
              </th>
            ))}
            {extraCredit.map((x) => (
              <th key={x.id} scope="col" className="min-w-36 sideways:min-w-32" data-testid="grades-extra-column">
                <span className="grades-label grades-late">Extra credit</span>
                <span className="mt-1 block font-semibold">{x.title}</span>
                <span className="block text-xs text-slate-500">
                  {x.categoryName} · up to {Number(x.possible.toFixed(2))} points
                </span>
              </th>
            ))}
            {unitAverage && (
              <th scope="col" className="min-w-36 sideways:min-w-32">
                <span className="block font-semibold">Unit average</span>
                <span className="grades-note">Scores you&rsquo;ve shared, due or not.</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {groups.map((g, gi) => (
            <Fragment key={g.period?.id ?? "all"}>
              {averages[gi] ? (
                <AverageRow
                  average={averages[gi]}
                  period={selected ? null : (g.period?.label ?? null)}
                  columns={columns}
                  extra={extraCredit.length}
                  unitAverage={unitAverage}
                />
              ) : (
                !selected &&
                g.period && (
                  <tr className="grades-bar">
                    <th scope="rowgroup" className="grades-name">
                      {g.period.label}
                    </th>
                    <td colSpan={span - 1} />
                  </tr>
                )
              )}
              {g.rows.length === 0 && g.period && (
                <tr>
                  <td colSpan={span} className="py-4 text-slate-500">
                    <span className="sticky left-4 inline-block">No students in {g.period.label} yet.</span>
                  </td>
                </tr>
              )}
              {g.rows.map((r, ri) => (
                <tr key={`${r.periodId}:${r.studentId}`} className={ri % 2 === 1 ? "grades-stripe" : undefined} data-testid="grades-row">
                  <th scope="row" className="grades-name">
                    {r.isTest ? (
                      <>
                        <span className="font-semibold text-slate-900">{r.name}</span>
                        <span className="font-normal text-slate-600"> · doesn&rsquo;t count</span>
                      </>
                    ) : (
                      <Link
                        href={studentPath(courseId, r.studentId, { period: selected?.id })}
                        className="font-semibold text-slate-900 underline-offset-2 hover:underline"
                      >
                        {r.name}
                      </Link>
                    )}
                    {!g.period && <span className="block text-xs font-normal text-slate-500">{shortPeriod(r.periodLabel)}</span>}
                  </th>
                  <td className="grades-total" data-testid="class-grade">
                    <ClassGradeBox
                      href={r.isTest ? null : `${studentPath(courseId, r.studentId, { period: selected?.id, semester: grades.semester })}#class-grade`}
                      label={`${r.name}: class grade ${r.classGrade === null ? "not yet" : `${gradeText(r.classGrade)}${r.letter ? `, ${r.letter}` : ""}`}, how it's worked out`}
                    >
                      {r.classGrade === null ? <span className="font-normal text-slate-500">None yet</span> : gradeText(r.classGrade)}
                      {r.letter && <span className="ml-2" data-testid="letter">{r.letter}</span>}
                      {r.beside && (
                        <span className="block text-xs font-normal text-slate-600" data-testid="beside">
                          {termName(r.beside.term)}: {savedText(r.beside)}
                        </span>
                      )}
                      {r.notShared > 0 && (
                        <span className="block text-xs font-normal text-slate-500">
                          {r.notShared === 1 ? "1 score not shared" : `${r.notShared} scores not shared`}
                        </span>
                      )}
                    </ClassGradeBox>
                  </td>
                  {r.cells.map((cell, i) => (
                    <Cell
                      key={columns[i].activityId}
                      cell={cell}
                      show={shownAs(columns[i], cell)}
                      href={cellHref(courseId, columns[i], cell, r.studentId)}
                      excuse={cell?.mode === "graded" ? { courseId, activityId: columns[i].activityId, studentId: r.studentId, name: r.name, title: columns[i].title } : null}
                      accept={cell?.kind === "lab" && cell.status === "late" ? { courseId, studentId: r.studentId, name: r.name } : null}
                    />
                  ))}
                  {extraCredit.map((x, i) => (
                    <td key={x.id} data-testid="grades-extra">
                      {extraCreditText(r.extra[i] ?? 0, x.possible)}
                    </td>
                  ))}
                  {unitAverage && (
                    <td className="font-semibold" data-testid="grades-average">
                      {r.average === null ? <span className="font-normal text-slate-500">None yet</span> : percent(r.average)}
                    </td>
                  )}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
        {averages.length > groups.length && (
          <tfoot>
            <AverageRow average={averages[averages.length - 1]} period={null} columns={columns} extra={extraCredit.length} unitAverage={unitAverage} />
          </tfoot>
        )}
      </table>
    </GradesScroll>
  );
}

/** A class grade: a link to how it's worked out. The Test student has no page of its own, so just the grade. */
function ClassGradeBox({ href, label, children }: { href: string | null; label: string; children: React.ReactNode }) {
  if (!href) return <span className="text-base font-bold">{children}</span>;
  return (
    <Link href={href} aria-label={label} className="grades-link text-base font-bold">
      {children}
    </Link>
  );
}

/** The item's own page. */
function itemHref(courseId: string, c: ClassGrades["columns"][number]): string {
  if (c.kind === "lab") return labActivityPath(courseId, c.activityId);
  if (c.kind === "test") return testPath(courseId, c.testId!);
  if (c.kind === "video") return videoPath(courseId, c.videoId!);
  if (c.kind === "handin") return handInPath(courseId, c.handInId!);
  return practicePath(courseId, c.reviewId!);
}

/** Points or percent for a cell. Ungraded work isn't worth points, except an assessment, which has its own. */
function shownAs(c: ClassGrades["columns"][number], cell: GradeCell | null): ShownAs {
  return { as: c.graded || c.kind === "test" ? c.view : "percent", worth: cell?.points?.possible ?? c.worth };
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

/** A navy bar with averages: a period's (at the top of its group), or All periods (at the bottom, or the top of one list). */
function AverageRow({
  average: a,
  period,
  columns,
  extra,
  unitAverage,
}: {
  average: ClassGrades["averages"][number];
  /** The period's name, where the bar also starts its group. */
  period: string | null;
  columns: ClassGrades["columns"];
  extra: number;
  unitAverage: boolean;
}) {
  return (
    <tr className="grades-bar" data-testid="grades-period-average">
      <th scope={period ? "rowgroup" : "row"} className="grades-name font-semibold">
        {period ? (
          <>
            {period}
            <span className="grades-note">Average</span>
          </>
        ) : a.label === "All periods" ? (
          "All periods"
        ) : (
          `${shortPeriod(a.label)} average`
        )}
      </th>
      <td className="grades-total font-semibold" data-testid="class-grade-average">
        {a.classGrade === null ? <span className="font-normal">None yet</span> : gradeText(a.classGrade)}
      </td>
      {a.columns.map((c, i) => (
        <td key={columns[i].activityId}>
          <span className="block font-semibold">
            {c.average === null ? <span className="font-normal">None yet</span> : scoreText(c.average, shownAs(columns[i], null))}
          </span>
          {c.of > 0 && (
            <span className="grades-note">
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
        <td key={`extra-${i}`} />
      ))}
      {unitAverage && (
        <td className="font-semibold">
          {a.average === null ? <span className="font-normal">None yet</span> : percent(a.average)}
        </td>
      )}
    </tr>
  );
}

function Cell({
  cell,
  show,
  href,
  excuse,
  accept,
}: {
  cell: GradeCell | null;
  show: ShownAs;
  href: string | null;
  /** Work that counts for a grade: Excuse, or Stop excusing. */
  excuse: { courseId: string; activityId: string; studentId: string; name: string; title: string } | null;
  /** A Late lab: "Accept late work" under it. */
  accept: { courseId: string; studentId: string; name: string } | null;
}) {
  const { main, late } = cellText(cell, show);
  if (!cell || !href) {
    return (
      <td title="Not assigned, or not in the period then" data-testid="grades-cell">
        <span data-testid="grades-cell-text">—</span>
      </td>
    );
  }
  // A status is a label with a word in it; a score is a number.
  const label =
    cell.status === "missing"
      ? "grades-label grades-missing"
      : main.startsWith("Late")
        ? "grades-label grades-late"
        : main.startsWith("To grade") || main.startsWith("Handed in")
          ? "grades-label grades-waiting"
          : cell.status === "graded" || cell.status === "late" || cell.status === "complete" || cell.status === "submitted"
            ? "font-semibold"
            : "text-slate-600";
  const link = (
    <Link href={href} className="grades-link" data-testid="grades-cell-text">
      <span className={label}>{main}</span>
      {late && <span className="mt-1 block text-xs"><span className="grades-label grades-late">{late}</span></span>}
      {cell.unshared && cell.status !== "excused" && <span className="block text-xs font-normal text-slate-500">Not shared yet</span>}
      {cell.toGrade && (cell.status === "graded" || cell.status === "late") && (
        <span className="block text-xs font-semibold text-brand-700">New version to grade</span>
      )}
      {cell.otherSemester && <span className="block text-xs font-normal text-slate-600">Counts in {termName(cell.otherSemester)}</span>}
      {cell.dropped && <span className="block text-xs font-normal text-slate-600">Dropped</span>}
    </Link>
  );
  return (
    <td data-testid="grades-cell">
      {excuse ? (
        <ExcusableCell {...excuse} excused={cell.status === "excused"}>
          {link}
        </ExcusableCell>
      ) : (
        link
      )}
      {accept && cell.kind === "lab" && (
        <div>
          <AcceptLateWork courseId={accept.courseId} labAssignmentId={cell.assignmentId} studentId={accept.studentId} name={accept.name} />
        </div>
      )}
    </td>
  );
}
