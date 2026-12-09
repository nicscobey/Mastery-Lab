import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { AttentionNote } from "@/app/ui/attention-notes";
import { Card } from "@/app/ui/card";
import { ClassHeader, ClassSkeleton } from "@/app/ui/class-header";
import { LocalTime } from "@/app/ui/local-time";
import { PeriodChips } from "@/app/ui/period-chips";
import { ProgressBar } from "@/app/ui/progress-bar";
import { AssignmentCards } from "@/app/ui/student-home";
import { StatusBadge, classLabel } from "@/app/ui/student-class-list";
import { flagText, getAttentionFlags, targetOf } from "@/lib/attention";
import { requireUser } from "@/lib/auth";
import { findTeacherClass, getClassContent, getClassProficiency } from "@/lib/class-content";
import { periodsLabel, proficientLabel, shortPeriod } from "@/lib/class-units";
import { getStudentClasses, isUuid } from "@/lib/classes";
import { getWatchList } from "@/lib/dashboard";
import {
  classPath,
  classStudentsPath,
  classUnitsPath,
  practicePath,
  practiceStudentPath,
  skillPath,
  studentPath,
} from "@/lib/paths";
import { getMyAssignments } from "@/lib/practice";
import { dismissFlag, dismissWatch } from "@/lib/watch-actions";

export const metadata: Metadata = {
  title: "Class",
};

const COMING_UP_DAYS = 14;

// Teachers: a class's Overview (docs/navigation-redesign-tech.md §3.1). An old
// link to one of their periods (/classes/[periodId]) goes to the period's new
// address. Students: one of their classes, as before.
export default function ClassPage({ params, searchParams }: PageProps<"/classes/[id]">) {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <ClassOrPeriod id={id} period={typeof query.period === "string" ? query.period : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function ClassOrPeriod({ id, period }: { id: string; period: string | null }) {
  const user = await requireUser();
  if (user.isTeacher) {
    const found = await findTeacherClass(user.id, id);
    if (found?.kind === "period") redirect(classStudentsPath(found.courseId, id));
    if (found?.kind === "course") return <Overview teacherId={user.id} courseId={id} periodId={period} />;
  }
  // A teacher can also be enrolled as a student in someone else's class.
  return <StudentClassDetail userId={user.id} id={id} />;
}

async function Overview({ teacherId, courseId, periodId }: { teacherId: string; courseId: string; periodId: string | null }) {
  const content = await getClassContent(teacherId, courseId);
  if (!content) notFound();
  const openPeriods = content.periods.filter((p) => !p.archived);
  const selected = openPeriods.find((p) => p.id === periodId) ?? null;
  const inView = new Set(selected ? [selected.id] : openPeriods.map((p) => p.id));
  const current = content.units.find((u) => u.id === content.course.currentUnitId) ?? null;
  const currentSkills = current ? content.skills.filter((s) => s.unitId === current.id && !s.archived) : [];

  const [watch, flags, proficiency] = await Promise.all([
    getWatchList(teacherId),
    getAttentionFlags(teacherId, courseId),
    getClassProficiency(courseId, currentSkills.map((s) => s.id)),
  ]);
  // Watch flags first (the most recent first), then missing work and inactive students.
  const attention = [
    ...watch
      .filter((w) => w.classId && inView.has(w.classId))
      .map((w) => ({
        key: w.key,
        studentId: w.studentId,
        studentName: w.studentName,
        periodId: w.classId,
        context: w.context,
        reasons: <>{w.reasons.join(" · ")}</>,
        viewHref: w.detailsHref,
        dismiss: dismissWatch.bind(null, w.studentId, w.assignmentId),
      })),
    ...flags
      .filter((f) => inView.has(f.periodId))
      .map((f) => ({
        key: f.key,
        studentId: f.studentId,
        studentName: f.studentName,
        periodId: f.periodId as string | null,
        context: f.kind === "missing" ? "Graded practice" : "Practice is open in their period",
        reasons: <AttentionNote note={{ text: flagText(f), dueAt: f.kind === "missing" ? f.dueAt : null }} />,
        viewHref:
          f.kind === "missing"
            ? practiceStudentPath(courseId, f.reviewId, f.periodId, f.studentId)
            : studentPath(courseId, f.studentId),
        dismiss: dismissFlag.bind(null, f.studentId, targetOf(f)),
      })),
  ];
  const ATTENTION_SHOWN = 8;

  const now = new Date().getTime();
  const horizon = now + COMING_UP_DAYS * 24 * 60 * 60 * 1000;
  const labelFor = new Map(content.periods.map((p) => [p.id, p.label]));
  const comingUp = content.activities
    .filter((a) => !a.archived)
    .flatMap((a) => {
      const due = a.assignments.filter(
        (x) => !x.archived && inView.has(x.periodId) && x.dueAt && Date.parse(x.dueAt) >= now && Date.parse(x.dueAt) <= horizon,
      );
      if (due.length === 0) return [];
      const soonest = due.map((x) => x.dueAt!).sort()[0];
      return [{ activity: a, soonest, periods: periodsLabel(due.map((x) => labelFor.get(x.periodId) ?? "")) }];
    })
    .sort((x, y) => x.soonest.localeCompare(y.soonest));

  const periodFilter = (
    <PeriodChips
      periods={openPeriods}
      selectedId={selected?.id ?? null}
      allHref={classPath(courseId)}
      hrefFor={(id) => `${classPath(courseId)}?period=${id}`}
    />
  );

  return (
    <div className="space-y-6">
      <ClassHeader content={content} tab="overview" aside={periodFilter} />

      <div className="grid items-start gap-6 md:grid-cols-2">
        <Card title="Needs your attention">
          {attention.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-500">
              Nobody right now. Students who are stuck or whose activity needs a look show here.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {attention.slice(0, ATTENTION_SHOWN).map((item) => (
                <li key={item.key} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-5 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p>
                      <Link
                        href={studentPath(courseId, item.studentId)}
                        className="font-medium text-slate-900 hover:text-brand-700"
                      >
                        {item.studentName}
                      </Link>
                      {item.periodId && <span className="text-slate-500"> · {shortPeriod(labelFor.get(item.periodId) ?? "")}</span>}
                    </p>
                    <p className="text-slate-500">{item.context}</p>
                    <p className="text-amber-800">{item.reasons}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {item.viewHref && (
                      <Link href={item.viewHref} className="rounded-md px-2 py-1 font-medium text-brand-700 hover:bg-brand-50">
                        View
                      </Link>
                    )}
                    <ActionButton action={item.dismiss} label="Mark as helped" pendingLabel="Saving…" />
                  </div>
                </li>
              ))}
              {attention.length > ATTENTION_SHOWN && (
                <li className="px-5 py-3 text-sm">
                  <Link href={classStudentsPath(courseId, selected?.id)} className="font-medium text-brand-700 hover:text-brand-800">
                    {attention.length - ATTENTION_SHOWN} more on the Students tab →
                  </Link>
                </li>
              )}
            </ul>
          )}
        </Card>

        <Card title="Coming up" description={`Due in the next ${COMING_UP_DAYS} days`}>
          {comingUp.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-500">Nothing is due in the next {COMING_UP_DAYS} days.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {comingUp.map(({ activity, soonest, periods }) => (
                <li key={activity.activityId}>
                  <Link
                    href={practicePath(courseId, activity.reviewId)}
                    className="flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-slate-50"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <KindTag />
                      <span className="truncate font-medium text-slate-900">{activity.title}</span>
                    </span>
                    <span className="shrink-0 text-slate-500">
                      {periods} · <LocalTime value={soonest} dateOnly />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card
        title={current ? `${current.title} · skill proficiency` : "Skill proficiency"}
        description={
          current
            ? `Share of students proficient in each skill, ${selected ? shortPeriod(selected.label) : "all periods"}, this school year.`
            : undefined
        }
        action={
          <Link href={classUnitsPath(courseId)} className="shrink-0 text-sm font-medium text-brand-700 hover:text-brand-800">
            {current ? "Open unit →" : "Go to Units →"}
          </Link>
        }
      >
        {!current ? (
          <p className="px-5 py-4 text-sm text-slate-500">
            No unit is marked Current. Mark one on the Units tab to see its skills here.
          </p>
        ) : currentSkills.length === 0 ? (
          <p className="px-5 py-4 text-sm text-slate-500">This unit has no skills yet.</p>
        ) : (
          <ul className="space-y-3 px-5 py-4">
            {currentSkills.map((s) => {
              const row = proficiency.find((r) => r.skillId === s.id && r.periodId === (selected?.id ?? null));
              const pct = row && row.active > 0 ? (100 * row.proficient) / row.active : null;
              return (
                <li key={s.id} className="grid grid-cols-[minmax(0,14rem)_minmax(0,1fr)_4rem] items-center gap-3 text-sm">
                  <Link href={skillPath(courseId, s.id)} className="truncate text-slate-900 hover:text-brand-700">
                    {s.title}
                  </Link>
                  {pct === null ? (
                    <span className="text-slate-400">Not practiced yet</span>
                  ) : (
                    <ProgressBar value={pct} label={`${s.title}: ${proficientLabel(row!.active, row!.proficient)} proficient`} />
                  )}
                  <span className="text-right tabular-nums text-slate-700">
                    {row ? proficientLabel(row.active, row.proficient) : "—"}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <p className="text-sm text-slate-600">
        Class codes, rosters and each student&rsquo;s work are on the{" "}
        <Link href={classStudentsPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
          Students
        </Link>{" "}
        tab.
      </p>
    </div>
  );
}

function KindTag() {
  return <span className="rounded-md bg-accent-50 px-2 py-0.5 text-xs font-semibold text-accent-700">Practice</span>;
}

// A student's view of one class: its live assignments (my_assignments only
// lists active enrollments and non-archived assignments).
async function StudentClassDetail({ userId, id }: { userId: string; id: string }) {
  if (!isUuid(id)) notFound();
  const [classes, assignments] = await Promise.all([getStudentClasses(userId), getMyAssignments()]);
  const c = classes.find((x) => x.id === id);
  if (!c) notFound();
  const mine = assignments.filter((a) => a.classId === c.id);
  const label = [c.teacherName, classLabel(c)].filter(Boolean).join(" · ");

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{c.name}</h1>
        {c.status === "removed" ? (
          <StatusBadge tone="slate">Removed</StatusBadge>
        ) : c.archived ? (
          <StatusBadge tone="slate">Archived</StatusBadge>
        ) : null}
      </div>
      {label && <p className="mt-1 text-slate-600">{label}</p>}

      <Card className="mt-8" title="Assignments">
        {c.status === "removed" ? (
          <p className="px-5 py-6 text-sm text-slate-500">
            You&rsquo;re no longer in this class, so its assignments aren&rsquo;t available.
          </p>
        ) : (
          <AssignmentCards
            assignments={mine}
            emptyText="No assignments in this class yet. They'll appear here when your teacher assigns a review."
          />
        )}
      </Card>
    </>
  );
}
