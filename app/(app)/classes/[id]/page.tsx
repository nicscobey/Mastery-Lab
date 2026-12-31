import { EditorsOnly } from "@/app/ui/class-role";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { AttentionNote } from "@/app/ui/attention-notes";
import { Card } from "@/app/ui/card";
import { ClassHeader, ClassSkeleton } from "@/app/ui/class-header";
import { StudentOverview } from "@/app/ui/class-overview";
import { LocalTime } from "@/app/ui/local-time";
import { NeedsGrading } from "@/app/ui/needs-grading";
import { PeriodChips } from "@/app/ui/period-chips";
import { PeriodRace } from "@/app/ui/period-race";
import { ProgressBar } from "@/app/ui/progress-bar";
import { StudentClassNews } from "@/app/ui/home/student-class-news";
import { StudentClassGone, StudentClassHeader } from "@/app/ui/student-class";
import { flagText, getAttentionFlags, targetOf } from "@/lib/attention";
import { requireUser } from "@/lib/auth";
import { findTeacherClass, getClassProficiency, getClassWork, getPinnedResources, getUnitSkills } from "@/lib/class-content";
import { getMyClassNews } from "@/lib/class-news-data";
import { filesFor } from "@/lib/content-files-data";
import { createClient } from "@/lib/supabase/server";
import { ToastProvider } from "@/app/ui/toast";
import { periodsLabel, proficientLabel, shortPeriod } from "@/lib/class-units";
import { getLab } from "@/lib/labs/registry";
import { KindTag } from "@/app/ui/kind-tag";
import { SubmitWord } from "@/app/ui/submit-by";
import { submitByOf } from "@/lib/submit-by";
import { getSubmitWays } from "@/lib/submit-ways-data";
import { getWatchList } from "@/lib/dashboard";
import { getMyOverview } from "@/lib/class-overview-data";
import { getCoursePeriodRace } from "@/lib/game-data";
import { getMyGroups } from "@/lib/my-groups-data";
import { NO_FILTERS } from "@/lib/grade-filters";
import { getWorkToGrade } from "@/lib/needs-grading-data";
import { leftText } from "@/lib/semester-close";
import { getSemesterState } from "@/lib/semester-close-data";
import { termName } from "@/lib/semesters";
import {
  classGradesPath,
  classPath,
  classStudentsPath,
  resourcePath,
  classUnitsPath,
  classWorkPath,
  graderPath,
  handInPath,
  labActivityPath,
  newClassNewsPath,
  practicePath,
  practiceStudentPath,
  skillPath,
  studentPath,
  testLivePath,
  testPath,
  testResultsPath,
  videoPath,
} from "@/lib/paths";
import { getStudentCourse, resolveStudentClass } from "@/lib/student-pages-data";
import type { UnitView } from "@/lib/unit-weeks";
import { dismissFlag, dismissWatch } from "@/lib/watch-actions";
import { isLesson, lessonMark } from "@/lib/lessons/kind";

export const metadata: Metadata = {
  title: "Class",
};

const COMING_UP_DAYS = 14;

// Teachers: a class's Dashboard (docs/navigation-redesign-tech.md §3.1). An old
// link to one of their periods (/classes/[periodId]) goes to the period's new
// address. Students: Overview.
export default function ClassPage({ params, searchParams }: PageProps<"/classes/[id]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <ClassOrPeriod
            id={id}
            period={typeof query.period === "string" ? query.period : null}
            unit={typeof query.unit === "string" ? query.unit : null}
            view={query.view === "list" || query.view === "week" ? query.view : null}
          />
        ))}
      </Suspense>
    </main>
  );
}

async function ClassOrPeriod({ id, period, unit, view }: { id: string; period: string | null; unit: string | null; view: UnitView | null }) {
  const user = await requireUser();
  if (user.isTeacher) {
    const found = await findTeacherClass(id);
    if (found?.kind === "period") redirect(classStudentsPath(found.courseId, id));
    if (found?.kind === "course") return <Dashboard teacherId={found.access.ownerId} canEdit={found.access.canEdit} courseId={id} periodId={period} />;
  }
  // A teacher can also be enrolled as a student in someone else's class.
  return <StudentClass userId={user.id} id={id} unit={unit} view={view} />;
}

async function Dashboard({ teacherId, canEdit, courseId, periodId }: { teacherId: string; canEdit: boolean; courseId: string; periodId: string | null }) {
  const content = await getClassWork(teacherId, courseId);
  if (!content) notFound();
  if (content.course.closedAt) redirect(classUnitsPath(courseId));
  const openPeriods = content.periods.filter((p) => !p.archived);
  const selected = openPeriods.find((p) => p.id === periodId) ?? null;
  const inView = new Set(selected ? [selected.id] : openPeriods.map((p) => p.id));
  const current = content.units.find((u) => u.id === content.course.currentUnitId) ?? null;
  const skillsRead = current ? getUnitSkills(teacherId, courseId, current.id) : Promise.resolve([]);

  const [currentSkills, watch, flags, proficiency, race, semesters, toGrade, pinned, ways] = await Promise.all([
    skillsRead,
    // The flag across classes shows on Students and Home, not here.
    getWatchList(teacherId, { periodIds: [...inView], speed: false }),
    getAttentionFlags(teacherId, courseId),
    skillsRead.then((skills) => getClassProficiency(courseId, skills.map((s) => s.id))),
    getCoursePeriodRace(courseId),
    getSemesterState(courseId),
    getWorkToGrade(),
    getPinnedResources(courseId),
    getSubmitWays(),
  ]);
  const ended = (semesters?.terms ?? []).filter((t) => t.ended && !t.readyAt);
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
        context:
          f.kind === "missing"
            ? f.work.kind === "lab"
              ? isLesson(f.work.labId)
                ? "Graded lesson"
                : "Graded lab"
              : f.work.kind === "test"
                ? f.paused
                  ? "Their time has closed; a day after, it's submitted automatically"
                  : "Graded test"
                : f.work.kind === "handin"
                  ? "Hand-in"
                  : "Graded practice"
            : "Work is open in their period",
        reasons: <AttentionNote note={{ text: flagText(f), dueAt: f.kind === "missing" ? f.dueAt : null }} />,
        viewHref:
          f.kind === "missing"
            ? f.work.kind === "lab"
              ? labActivityPath(courseId, f.work.activityId, f.periodId)
              : f.work.kind === "test"
                ? f.paused
                  ? testLivePath(courseId, f.work.testId, f.periodId)
                  : testResultsPath(courseId, f.work.testId, f.periodId)
                : f.work.kind === "handin"
                  ? f.late
                    ? graderPath(courseId, f.work.handInId, f.periodId, f.studentId)
                    : handInPath(courseId, f.work.handInId, "results")
                  : practiceStudentPath(courseId, f.work.reviewId, f.periodId, f.studentId)
            : studentPath(courseId, f.studentId),
        // A paused test goes once resumed or submitted, not by Dismiss.
        dismiss: f.kind === "missing" && f.paused ? null : dismissFlag.bind(null, f.studentId, targetOf(f)),
      })),
  ];
  const ATTENTION_SHOWN = 8;

  const now = new Date().getTime();
  const horizon = now + COMING_UP_DAYS * 24 * 60 * 60 * 1000;
  const labelFor = new Map(content.periods.map((p) => [p.id, p.label]));
  // Practice, labs, videos and hand-ins due soon (phase 7: labs too); tests closing soon (phase 8).
  const dueSoon = (assignments: { archived: boolean; periodId: string; dueAt: string | null }[]) =>
    assignments.filter(
      (x) => !x.archived && inView.has(x.periodId) && x.dueAt && Date.parse(x.dueAt) >= now && Date.parse(x.dueAt) <= horizon,
    );
  const comingUp = [
    ...content.activities.filter((a) => !a.archived).map((a) => ({
      key: a.activityId,
      kind: "practice" as const,
      title: a.title,
      href: practicePath(courseId, a.reviewId),
      due: dueSoon(a.assignments),
    })),
    ...content.labs.filter((l) => !l.archived).map((l) => ({
      key: l.activityId,
      kind: "lab" as const,
      ...lessonMark(l.labId),
      title: getLab(l.labId)?.name ?? l.labId,
      href: labActivityPath(courseId, l.activityId),
      due: dueSoon(l.assignments),
    })),
    ...content.videos.filter((v) => !v.archived).map((v) => ({
      key: v.activityId,
      kind: "video" as const,
      title: v.title,
      href: videoPath(courseId, v.videoId),
      due: dueSoon(v.assignments),
    })),
    ...content.handIns.filter((h) => !h.archived).map((h) => ({
      key: h.activityId,
      kind: "handin" as const,
      title: h.title,
      href: handInPath(courseId, h.handInId),
      due: dueSoon(h.assignments),
    })),
    ...content.tests
      .filter((t) => !t.archived && t.status === "published")
      .map((t) => ({
        key: t.activityId,
        kind: "test" as const,
        testKind: t.kind,
        title: t.title,
        href: testPath(courseId, t.testId),
        due: dueSoon(t.assignments.map((x) => ({ ...x, dueAt: x.closesAt }))),
      })),
  ]
    .filter((x) => x.due.length > 0)
    .map((x) => ({
      ...x,
      soonest: x.due.map((d) => d.dueAt!).sort()[0],
      periods: periodsLabel(x.due.map((d) => labelFor.get(d.periodId) ?? "")),
    }))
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
      <ClassHeader
        content={content}
        tab="dashboard"
        aside={periodFilter}
        action={
          <EditorsOnly>
            <Link href={newClassNewsPath(courseId)} className="btn btn-plain">
              Post class news
            </Link>
          </EditorsOnly>
        }
      />

      {pinned.length > 0 && (
        <section aria-labelledby="pinned-title" className="rounded-xl border border-violet-200 bg-violet-50/60 px-5 py-4" data-testid="pinned-resources">
          <h2 id="pinned-title" className="text-sm font-semibold text-slate-900">
            Pinned for the class
          </h2>
          <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
            {pinned.map((r) => (
              <li key={r.id} className="flex items-center gap-2">
                <Link href={resourcePath(content.course.id, r.id)} className="font-medium text-brand-700 underline-offset-2 hover:underline">
                  {r.title}
                </Link>
                {!r.visible && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">Draft</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <NeedsGrading
        rows={toGrade && toGrade.filter((r) => r.courseId === courseId && inView.has(r.periodId))}
        gradesHref={classGradesPath(courseId, { unit: "all", period: selected?.id, filters: { ...NO_FILTERS, status: ["to_grade"] } })}
      />

      <div className="grid items-start gap-6 md:grid-cols-2">
        <div id="needs-attention" className="scroll-mt-4">
        <Card title="Needs your attention">
          <EditorsOnly settings>{ended.map((t) => (
            <p key={t.term} className="border-b border-slate-100 px-5 py-3 text-sm text-slate-800" data-testid="semester-ended">
              <span className="font-medium text-slate-900">{termName(t.term)} has ended.</span> {leftText(t.toGrade, t.unshared) ?? "Everything handed in is graded and shared"}.{" "}
              <Link href={classGradesPath(courseId, { unit: "all", semester: t.term })} className="font-medium text-brand-700 hover:text-brand-800">
                Check the grades and mark them ready
              </Link>
            </p>
          ))}</EditorsOnly>
          {attention.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-500">
              Nobody right now. Students who are stuck or whose activity needs a look show here.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {attention.slice(0, ATTENTION_SHOWN).map((item) => (
                <li key={item.key} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-5 py-3 text-sm">
                  <div className="min-w-0 flex-1 basis-52">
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
                    {item.dismiss && <ActionButton action={item.dismiss} label="Dismiss" pendingLabel="Dismissing…" />}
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
        </div>

        <Card title="Coming up" description={`Due in the next ${COMING_UP_DAYS} days`}>
          {comingUp.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-500">Nothing is due in the next {COMING_UP_DAYS} days.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {comingUp.map(({ key, kind, title, href, soonest, periods, ...rest }) => (
                <li key={key} data-testid="coming-up">
                  <Link href={href} className="flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-slate-50">
                    <span className="flex min-w-0 items-center gap-2">
                      <KindTag kind={"lesson" in rest ? "lesson" : kind} testKind={"testKind" in rest ? rest.testKind : undefined} />
                      <span className="truncate font-medium text-slate-900">{title}</span>
                    </span>
                    <span className="shrink-0 text-right text-slate-500">
                      {periods} · <LocalTime value={soonest} dateOnly />
                      <SubmitWord by={submitByOf(kind, ways.get(key))} whole className="block text-slate-700" />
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
            No unit is marked Current. {canEdit ? "Mark one on the Units tab to see its skills here." : "Its skills show here once one is."}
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
                  {canEdit ? (
                    <Link href={skillPath(courseId, s.id)} className="truncate text-slate-900 hover:text-brand-700">
                      {s.title}
                    </Link>
                  ) : (
                    <span className="truncate text-slate-900">{s.title}</span>
                  )}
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

      {race && <PeriodRace race={race} who="teacher" />}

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

// A student's Overview of the class (docs/class-overview-design.md). An old
// link with one of their periods' ids goes to the class, and one that opened a
// unit here goes to Unit work.
async function StudentClass({ userId, id, unit, view }: { userId: string; id: string; unit: string | null; view: UnitView | null }) {
  const found = await resolveStudentClass(userId, id);
  if (!found) notFound();
  if (found.kind === "period") redirect(classPath(found.courseId));
  if (found.status !== "active") return <StudentClassGone name={found.name} archived={found.status === "archived"} />;
  if (unit || view) redirect(classWorkPath(id, { unit, view }));
  const [course, overview, posts, groups] = await Promise.all([getStudentCourse(userId, id), getMyOverview(id), getMyClassNews(), getMyGroups()]);
  if (course?.ended) redirect(classWorkPath(id));
  if (!course || !overview) notFound();
  const news = posts.filter((p) => p.courseIds.includes(id));
  const files = await filesFor(await createClient(), news.find((p) => p.showing && !p.seen)?.html);
  return (
    <>
      <StudentClassHeader course={course} tab="overview" />
      <ToastProvider>
        {news.length > 0 && (
          <div className="mb-4">
            <StudentClassNews posts={news} files={files} courseId={id} wide />
          </div>
        )}
      </ToastProvider>
      <StudentOverview course={course} overview={overview} groups={groups.filter((g) => g.courseId === id)} />
    </>
  );
}
