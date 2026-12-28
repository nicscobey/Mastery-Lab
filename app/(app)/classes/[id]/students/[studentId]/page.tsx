import { isReadLab } from "@/lib/labs/read";
import { getStudentNotes } from "@/lib/student-notes-data";
import { whoSeesShared } from "@/lib/student-notes";
import { getClassTeachers } from "@/lib/class-staff-data";
import { StudentNotes } from "@/app/ui/student-notes";
import { EditorsOnly } from "@/app/ui/class-role";
import { SeeAsStudent } from "@/app/ui/see-as-student";
import { HomePanel } from "@/app/ui/home/panels";
import { StudentFollowers } from "@/app/ui/observers/who-follows";
import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { AttentionNote } from "@/app/ui/attention-notes";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { StudentGradeSummary } from "@/app/ui/class-grade";
import { ClassSkeleton } from "@/app/ui/class-header";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { RelativeDay } from "@/app/ui/relative-day";
import { StarWeeks } from "@/app/ui/star-weeks";
import { StudentSettings, UnitPicker } from "@/app/ui/student-settings";
import { StatusBadge } from "@/app/ui/student-class-list";
import { requireClassTeacher } from "@/lib/class-access";
import { firstNameOf } from "@/lib/class-overview";
import { KindTag } from "@/app/ui/kind-tag";
import { AcceptLateWork } from "@/app/ui/lab-assignment-forms";
import { formatScore, labStatusText } from "@/lib/lab-grades";
import { toTerm, type Term } from "@/lib/semesters";
import { getStudentClassGrade } from "@/lib/class-grade-data";
import { reportHref } from "@/lib/labs/registry";
import { classPath, classStudentsPath, labActivityPath, practiceStudentPath, studentPath } from "@/lib/paths";
import { markHelped } from "@/lib/student-actions";
import { SKILL_STATUS_LABEL, lastAnswersLabel, neighbors } from "@/lib/student-labels";
import { getClassStudent, type StudentSkillRow, type StudentWorkItem } from "@/lib/students";
import { getStudentObservers } from "@/lib/family";
import { isLesson } from "@/lib/lessons/kind";

export const metadata: Metadata = {
  title: "Student",
};

// One student in a class (docs/redesign-phase-4-plan.md §2). ?unit= is a unit
// id, "none" (No unit) or "all" (default: the current unit). ?period= keeps
// Previous / Next within the period picked on the Students tab.
export default function StudentPage({ params, searchParams }: PageProps<"/classes/[id]/students/[studentId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id, studentId }, query]) => (
          <Student
            courseId={id}
            studentId={studentId}
            unit={typeof query.unit === "string" ? query.unit : null}
            period={typeof query.period === "string" ? query.period : null}
            semester={toTerm(query.semester)}
          />
        ))}
      </Suspense>
    </main>
  );
}

async function Student({
  courseId,
  studentId,
  unit,
  period,
  semester,
}: {
  courseId: string;
  studentId: string;
  unit: string | null;
  period: string | null;
  semester: Term | null;
}) {
  const { teacherId } = await requireClassTeacher(courseId, "see");
  // First: the class grade is only for a student of this teacher's class.
  const student = await getClassStudent(teacherId, courseId, studentId);
  if (!student) notFound();
  const [grade, observers, notes, teachers] = await Promise.all([
    getStudentClassGrade(courseId, studentId, semester),
    getStudentObservers(studentId),
    getStudentNotes(courseId, studentId),
    getClassTeachers(courseId),
  ]);
  const { content, roster } = student;

  // Which unit: the one asked for, else the current unit, else all units.
  const unitIds = new Set(content.units.map((u) => u.id));
  const chosen =
    unit === "all" || unit === "none" || (unit && unitIds.has(unit)) ? unit : (content.course.currentUnitId ?? "all");
  const inUnit = (unitId: string | null) => chosen === "all" || (chosen === "none" ? unitId === null : unitId === chosen);
  const unitTitle =
    chosen === "all" ? "All units" : chosen === "none" ? "No unit" : (content.units.find((u) => u.id === chosen)?.title ?? "");

  // Previous / Next: the roster as the teacher saw it (the period they picked, needs attention first, then name).
  const scope = content.periods.some((p) => p.id === period) ? period : null;
  const list = roster.filter((r) => !scope || r.periodId === scope);
  const { previous, next } = neighbors(list, (r) => r.studentId === studentId);
  const keep = { period: scope, unit: unit && chosen === unit ? unit : null };
  const href = (id: string) => studentPath(courseId, id, keep);
  const unitHref = Object.fromEntries(
    [...content.units.map((u) => u.id), "none", "all"].map((u) => [u, studentPath(courseId, studentId, { period: scope, unit: u })]),
  );

  const primary = student.activePeriods[0] ?? null;
  const openPeriods = content.periods.filter((p) => !p.archived).map((p) => ({ id: p.id, label: p.label }));
  const work = student.work.filter((w) => inUnit(w.unitId));
  const skills = student.skills.filter((s) => inUnit(s.unitId));

  return (
    <div className="space-y-6">
      <PageTop>
        <nav aria-label="Breadcrumb" className="text-sm text-slate-500">
          <Link href={classPath(courseId)} className="font-medium text-slate-600 hover:text-slate-900">
            {content.course.name}
          </Link>
          {" / "}
          <Link href={classStudentsPath(courseId, scope)} className="font-medium text-slate-600 hover:text-slate-900">
            Students
          </Link>
          {" / "}
          <span className="text-slate-700">{student.name}</span>
        </nav>

        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="page-title">{student.name}</h1>
              {!primary && <StatusBadge tone="slate">Removed from this class</StatusBadge>}
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {student.activePeriods.length > 0 ? student.activePeriods.map((p) => p.label).join(" and ") : "Not in a period"}
              {" · last active "}
              <RelativeDay value={student.lastActiveAt} lowercase />
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <SeeAsStudent />
            {previous ? (
              <Link href={href(previous.studentId)} className={secondaryButtonClass}>
                &larr; Previous
              </Link>
            ) : (
              <span aria-disabled="true" className={`${secondaryButtonClass} pointer-events-none opacity-50`}>
                &larr; Previous
              </span>
            )}
            {next ? (
              <Link href={href(next.studentId)} className={secondaryButtonClass}>
                Next student &rarr;
              </Link>
            ) : (
              <span aria-disabled="true" className={`${secondaryButtonClass} pointer-events-none opacity-50`}>
                Next student &rarr;
              </span>
            )}
          </div>
        </header>
      </PageTop>

      {student.attention.length > 0 && content.course.closedAt === null && (
        <section
          aria-labelledby="attention"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-5 py-4"
        >
          <div className="min-w-0">
            <h2 id="attention" className="text-base font-semibold text-amber-900">
              Needs attention
            </h2>
            <ul className="mt-1 space-y-0.5 text-sm text-slate-700">
              {student.attention.map((a, i) => (
                <li key={i}>
                  <AttentionNote note={a} />
                </li>
              ))}
            </ul>
          </div>
          <ActionButton
            action={markHelped.bind(null, courseId, studentId, student.attention.map((a) => a.target))}
            label="Dismiss"
            pendingLabel="Dismissing…"
            tone="primary"
          />
        </section>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <StudentGradeSummary
            g={grade}
            courseId={courseId}
            semesterHref={(t) => `${studentPath(courseId, studentId, { period, unit, semester: t })}#class-grade`}
          />
          <section aria-labelledby="work" className="overflow-hidden panel">
            <header className="bar flex flex-wrap items-center justify-between gap-3 px-5 py-2">
              <h2 id="work" className="text-xl font-bold">
                Work
              </h2>
              <UnitPicker units={content.units} value={chosen} hrefFor={unitHref} />
            </header>
            {work.length === 0 ? (
              <p className="border-t border-slate-100 px-5 py-4 text-sm text-slate-500">
                No practice or labs for {student.name} in {chosen === "all" ? "this class" : unitTitle} yet.
              </p>
            ) : (
              <ul>
                {work.map((w) => (
                  <WorkRow
                    key={w.assignmentId}
                    item={w}
                    href={workHref(courseId, w, studentId)}
                    student={{ courseId, studentId, name: student.name }}
                  />
                ))}
              </ul>
            )}
            <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
              Tests will show here once they&rsquo;re added to units.
            </p>
          </section>

          <SkillsTable
            title={chosen === "all" ? "Skills in all units" : `Skills in ${unitTitle}`}
            skills={skills}
            groups={chosen === "all" ? [...content.units, { id: null, title: "No unit" }] : null}
          />

          <StarWeeks name={student.name} weeks={student.weeks} />
        </div>

        <div className="space-y-6">
          <div id="notes" className="scroll-mt-4">
            <StudentNotes
              key={studentId}
              courseId={courseId}
              studentId={studentId}
              name={student.name}
              notes={notes}
              sharedWith={whoSeesShared(teachers, student.activePeriods.map((p) => p.id))}
            />
          </div>
          <EditorsOnly>
            <StudentSettings
              courseId={courseId}
              studentId={studentId}
              name={student.name}
              className={content.course.name}
              extraTime={student.extraTime}
              period={primary}
              periods={openPeriods}
              carry={student.carry}
            />
          </EditorsOnly>
          {observers && (
            <HomePanel title="Observers" testId="student-family">
              <StudentFollowers observers={observers} firstName={firstNameOf(student.name)} />
            </HomePanel>
          )}
        </div>
      </div>
    </div>
  );
}

/** Practice: their work in that period. Labs: the report that counts, else the lab's period results. */
function workHref(courseId: string, item: StudentWorkItem, studentId: string): string {
  if (item.lab) {
    return item.lab.reportAttemptId
      ? reportHref(item.lab.labId, item.lab.reportAttemptId)
      : labActivityPath(courseId, item.lab.activityId, item.periodId);
  }
  return practiceStudentPath(courseId, item.reviewId!, item.periodId, studentId);
}

type RowStudent = { courseId: string; studentId: string; name: string };

const lateTag = <span className="tag-late">Late</span>;

function LabWorkRow({ item, href, student }: { item: StudentWorkItem; href: string; student: RowStudent }) {
  const lab = item.lab!;
  return (
    <li className="border-t border-slate-100" data-testid="student-work-lab">
      <Link
        href={href}
        className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-5 py-3 text-sm hover:bg-slate-50"
      >
        <KindTag kind={isLesson(lab.labId) ? "lesson" : "lab"} />
        <span className="min-w-0">
          <span className="font-semibold text-slate-900">{item.title}</span>
          <span className="block text-xs text-slate-600">
            {item.missing ? (
              <span className="rounded bg-red-50 px-1.5 py-0.5 font-semibold text-red-800">Missing</span>
            ) : item.late ? (
              lateTag
            ) : (
              labStatusText(lab.status, isLesson(lab.labId), isReadLab(lab.labId))
            )}
            {item.dueAt && (
              <>
                {" · due "}
                <LocalTime value={item.dueAt} dateOnly />
              </>
            )}
            {item.formerPeriodLabel && ` · in ${item.formerPeriodLabel}`}
          </span>
        </span>
        <span className={`text-right font-semibold ${lab.bestPct !== null ? "text-slate-900" : "text-slate-400"}`}>
          {lab.bestPct !== null ? formatScore(lab.bestPct) : "—"}
        </span>
      </Link>
      <EditorsOnly>
      {item.late && (
        <div className="px-5 pb-3 pl-[4.5rem] text-sm">
          <AcceptLateWork
            courseId={student.courseId}
            labAssignmentId={item.assignmentId}
            studentId={student.studentId}
            name={student.name}
          />
        </div>
      )}
      </EditorsOnly>
    </li>
  );
}

function WorkRow({ item, href, student }: { item: StudentWorkItem; href: string; student: RowStudent }) {
  if (item.lab) return <LabWorkRow item={item} href={href} student={student} />;
  const pct = Math.round(item.currentPct);
  return (
    <li className="border-t border-slate-100">
      <Link
        href={href}
        className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-5 py-3 text-sm hover:bg-slate-50"
      >
        <KindTag kind="practice" />
        <span className="min-w-0">
          <span className="font-semibold text-slate-900">{item.title}</span>
          <span className="block text-xs text-slate-600">
            {item.missing && (
              <span className="rounded bg-red-50 px-1.5 py-0.5 font-semibold text-red-800">Missing</span>
            )}
            {item.late && lateTag}
            {item.excused && "Excused"}
            {(item.missing || item.late || item.excused) && item.started && " · "}
            {item.started
              ? `${item.skillsProficient} of ${item.skillsTotal} ${item.skillsTotal === 1 ? "skill" : "skills"} proficient${item.missing || item.late ? " after the deadline" : ""}`
              : !item.missing && !item.late && !item.excused && "Not started"}
            {item.dueAt && (
              <>
                {" · due "}
                <LocalTime value={item.dueAt} dateOnly />
              </>
            )}
            {item.formerPeriodLabel && ` · in ${item.formerPeriodLabel}`}
          </span>
        </span>
        <span className={`text-right font-semibold ${item.started ? "text-slate-900" : "text-slate-400"}`}>
          {/* Grades keeps the best one by the due date, so the two can differ. */}
          {item.started ? (
            <>
              {pct}% <span className="text-xs font-normal text-slate-600">now</span>
            </>
          ) : (
            "—"
          )}
        </span>
      </Link>
    </li>
  );
}

function SkillsTable({
  title,
  skills,
  groups,
}: {
  title: string;
  skills: StudentSkillRow[];
  /** With All units: one group per unit, then No unit. */
  groups: { id: string | null; title: string }[] | null;
}) {
  const sections = groups
    ? groups.map((g) => ({ title: g.title, rows: skills.filter((s) => s.unitId === g.id) })).filter((g) => g.rows.length > 0)
    : [{ title: null, rows: skills }];
  return (
    <section aria-labelledby="skills" className="overflow-hidden panel">
      <h2 id="skills" className="bar px-5 py-3 text-xl font-bold">
        {title}
      </h2>
      {skills.length === 0 ? (
        <p className="border-t border-slate-100 px-5 py-4 text-sm text-slate-500">No skills here yet.</p>
      ) : (
        <table className="site-table w-full text-sm">
          <thead>
            <tr>
              <th scope="col" className="px-5 py-2">Skill</th>
              <th scope="col" className="px-3 py-2">Status</th>
              <th scope="col" className="px-5 py-2">Last 10</th>
            </tr>
          </thead>
          {sections.map((g) => (
            <tbody key={g.title ?? "unit"}>
              {g.title && (
                <tr className="key-row">
                  <th scope="rowgroup" colSpan={3} className="px-5 py-2">
                    {g.title}
                  </th>
                </tr>
              )}
              {g.rows.map((s) => (
                <tr key={s.id}>
                  <th scope="row" className="px-5 py-2.5 font-medium text-slate-900">
                    {s.title}
                  </th>
                  <td
                    className={`px-3 py-2.5 ${
                      s.status === "proficient" ? "font-medium text-accent-700" : s.status === "developing" ? "text-slate-700" : "text-slate-500"
                    }`}
                  >
                    {s.status === "proficient" && <span aria-hidden>✓ </span>}
                    {SKILL_STATUS_LABEL[s.status]}
                  </td>
                  <td className="px-5 py-2.5 text-slate-700">{lastAnswersLabel(s.last10Correct, s.last10Answers)}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      )}
    </section>
  );
}
