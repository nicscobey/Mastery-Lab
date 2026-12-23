import { PageTop } from "@/app/ui/page-top";
import Link from "next/link";
import { classPath, classUnitsPath, labActivityPath, newPracticePath, practicePeriodPath, testLivePath } from "@/lib/paths";
import { labCountsText } from "@/lib/lab-grades";
import { getLab } from "@/lib/labs/registry";
import { KindTag } from "@/app/ui/kind-tag";
import { Card } from "@/app/ui/card";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { ChevronRightIcon, ClassesIcon, PlusIcon, ReviewsIcon, TargetIcon } from "@/app/ui/icons";
import { LocalTime } from "@/app/ui/local-time";
import { ProgressBar } from "@/app/ui/progress-bar";
import { ModeBadge } from "@/app/ui/review-status";
import { StatCard } from "@/app/ui/stat-card";
import { WatchList } from "@/app/ui/watch-list";
import { SchoolCalendarAttention } from "@/app/ui/school-calendar-attention";
import { GuidedTour } from "@/app/ui/guided-tour";
import { TEACHER_HOME_TOUR } from "@/app/ui/tutorial-steps";
import { NeedsGrading } from "@/app/ui/needs-grading";
import { ShareToGrade } from "@/app/ui/to-grade-count";
import { waitingBy } from "@/lib/needs-grading";
import { getWorkToGrade } from "@/lib/needs-grading-data";
import { getCompletedTutorials } from "@/lib/tutorials";
import {
  getTeacherDashboard,
  getLiveTests,
  getTeacherLabs,
  type DashboardAssignment,
  type DashboardClass,
  type DashboardLab,
  type LiveTest,
  type TeacherDashboardData,
} from "@/lib/dashboard";

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n)}%`);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// Rendered inside Home's <Suspense> boundary.
export async function TeacherDashboard({ userId, displayName, note }: { userId: string; displayName: string; note?: React.ReactNode }) {
  const [data, labs, tutorials, live, toGrade] = await Promise.all([
    getTeacherDashboard(userId),
    getTeacherLabs(userId),
    getCompletedTutorials(),
    getLiveTests(userId),
    getWorkToGrade(),
  ]);
  const { totals } = data;
  const showTour = !tutorials.has("teacher_home");
  // Practice and skills are made inside a class: with one class, go straight there.
  const courseIds = [...new Set(data.classes.map((c) => c.courseId))];
  const onlyClass = courseIds.length === 1 ? courseIds[0] : null;

  return (
    <>
      <GuidedTour key={`teacher_home:${showTour}`} tourKey="teacher_home" steps={TEACHER_HOME_TOUR} show={showTour} />
      <PageTop>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="page-title">
              Welcome back, {displayName}
            </h1>
            <p className="mt-2 max-w-xl text-slate-600">
              {totals.liveAssignments > 0
                ? `Practice is live in ${plural(data.classes.filter((c) => c.liveAssignments > 0).length, "period", "periods")}. Here's where your students stand.`
                : "Here's where your classes stand."}
            </p>
          </div>
          <Link
            href={onlyClass ? newPracticePath(onlyClass) : "/classes?choose=practice"}
            className={`${primaryButtonClass} self-start sm:self-auto`}
            data-tour="create-review"
          >
            <PlusIcon className="size-4" />
            New practice
          </Link>
        </div>
      </PageTop>

      {note}
      {live.length > 0 && <LiveNow tests={live} />}
      <GettingStarted setup={data.setup} onlyClass={onlyClass} />
      {toGrade && <ShareToGrade byClass={waitingBy(toGrade, "courseId")} />}
      {data.setup.hasClass && <NeedsGrading rows={toGrade} className="mt-8" />}
      <SchoolCalendarAttention teacherId={userId} />
      <WatchList teacherId={userId} />

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label="Active periods"
          value={String(data.classes.length)}
          detail={`${plural(totals.students, "student", "students")} enrolled`}
          icon={ClassesIcon}
        />
        <StatCard
          label="Practice in progress"
          value={String(totals.liveAssignments)}
          detail={`${totals.practice} ungraded · ${totals.graded} graded`}
          icon={ReviewsIcon}
        />
        <StatCard
          label="Average proficiency"
          value={pct(totals.averagePct)}
          detail={totals.averagePct === null ? "No practice in progress yet" : "Across your students' practice in progress"}
          icon={TargetIcon}
        >
          {totals.averagePct !== null && <ProgressBar value={totals.averagePct} label="Average proficiency" />}
        </StatCard>
      </div>

      <div className="mt-8 grid gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-6 xl:col-span-2">
          <Assignments assignments={data.assignments} />
          {labs.length > 0 && <Labs labs={labs} />}
        </div>
        <div className="min-w-0">
          <ClassProgress classes={data.classes} />
        </div>
      </div>
    </>
  );
}

function LiveNow({ tests }: { tests: LiveTest[] }) {
  return (
    <section className="mt-8 rounded-xl border border-red-200 bg-red-50" aria-labelledby="live-now" data-testid="dashboard-live">
      <h2 id="live-now" className="flex items-center gap-2 px-5 pt-4 text-base font-semibold text-red-900">
        <span aria-hidden className="size-2 rounded-full bg-red-600" />
        Live now
      </h2>
      <ul className="divide-y divide-red-100 px-5 pb-2">
        {tests.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <span className="min-w-0">
              <span className="font-medium text-slate-900">{t.title}</span>
              <span className="text-slate-600">
                {" "}
                · {t.className} · {t.inProgress} working ·{" "}
                {t.closesAt ? (
                  <>
                    closes <LocalTime value={t.closesAt} />
                  </>
                ) : (
                  "open until you close it"
                )}
              </span>
            </span>
            <Link href={testLivePath(t.courseId, t.testId, t.periodId)} className="font-medium text-red-800 hover:text-red-950">
              Open live view
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function GettingStarted({ setup, onlyClass }: { setup: TeacherDashboardData["setup"]; onlyClass: string | null }) {
  const inClass = (show: "practice" | "skills") => (onlyClass ? classUnitsPath(onlyClass, show) : "/classes");
  const steps = [
    { done: setup.hasClass, label: "Create a class and share its join codes", href: "/classes/new" },
    { done: setup.hasReadyObjective, label: "Add at least 10 active questions to a skill", href: inClass("skills") },
    { done: setup.hasPublishedReview, label: "Build and publish a practice", href: inClass("practice") },
    { done: setup.hasAssignment, label: "Assign the practice to a period", href: inClass("practice") },
  ];
  if (steps.every((s) => s.done)) return null;
  return (
    <Card className="mt-8 p-5">
      <h2 className="panel-title">Getting started</h2>
      <ol className="mt-3 space-y-2">
        {steps.map((s, i) => (
          <li key={s.label} className="flex items-center gap-3 text-sm">
            <span
              className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                s.done ? "bg-accent-100 text-accent-700" : "bg-slate-100 text-slate-600"
              }`}
            >
              {s.done ? "✓" : i + 1}
            </span>
            {s.done ? (
              <span className="text-slate-500 line-through">{s.label}</span>
            ) : (
              <Link href={s.href} className="font-medium text-brand-700 hover:text-brand-800">
                {s.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}

function Assignments({ assignments }: { assignments: DashboardAssignment[] }) {
  return (
    <Card title="Practice in progress" description="Each practice in each period, soonest due first. Proficiency counts students who haven't started as 0%.">
      {assignments.length === 0 ? (
        <p className="px-5 py-6 text-sm text-slate-500">
          No practice in progress yet. Publish a practice, then assign it to periods from its page.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {assignments.map((a) => (
            <li key={a.id}>
              <Link
                href={practicePeriodPath(a.courseId, a.reviewId, a.classId)}
                className="block px-5 py-4 hover:bg-slate-50"
                data-testid="dashboard-assignment"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">
                      {a.reviewTitle} · {a.className}
                    </p>
                    <p className="mt-0.5 text-sm text-slate-500">
                      {a.dueAt ? (
                        <>
                          {a.mode === "graded" ? "Deadline" : "Due"} <LocalTime value={a.dueAt} />
                        </>
                      ) : (
                        "No due date"
                      )}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <ModeBadge mode={a.mode} />
                    <ChevronRightIcon className="size-4 text-slate-400" />
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-3">
                  <div className="flex-1">
                    <ProgressBar value={a.averagePct} label={`${a.reviewTitle}: average proficiency ${pct(a.averagePct)}`} />
                  </div>
                  <span className="w-10 text-right text-sm font-semibold text-slate-900 tabular-nums">{pct(a.averagePct)}</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  {a.fullyMastered} of {plural(a.activeStudents, "student", "students")} fully proficient
                  {a.notStarted > 0 && <> · {a.notStarted} not started</>}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Labs({ labs }: { labs: DashboardLab[] }) {
  return (
    <Card title="Labs in progress" description="Each lab in each period, soonest due first.">
      <ul className="divide-y divide-slate-100">
        {labs.map((l) => (
          <li key={l.id}>
            <Link
              href={labActivityPath(l.courseId, l.activityId, l.periodId)}
              className="block px-5 py-4 hover:bg-slate-50"
              data-testid="dashboard-lab"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 truncate font-medium text-slate-900">
                    <KindTag kind="lab" />
                    <span className="truncate">
                      {getLab(l.labId)?.name ?? l.labId} · {l.className}
                    </span>
                  </p>
                  <p className="mt-0.5 text-sm text-slate-500">
                    {l.graded ? "Graded" : "Not graded"}
                    {l.dueAt ? (
                      <>
                        {" · due "}
                        <LocalTime value={l.dueAt} />
                      </>
                    ) : (
                      " · no due date"
                    )}
                  </p>
                </div>
                <ChevronRightIcon className="size-4 shrink-0 text-slate-400" />
              </div>
              <p className="mt-1.5 text-xs text-slate-500">{labCountsText(l.counts)}</p>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ClassProgress({ classes }: { classes: DashboardClass[] }) {
  return (
    <Card title="Class progress" description="Average proficiency across each period's practice in progress.">
      {classes.length === 0 ? (
        <p className="px-5 py-6 text-sm text-slate-500">
          No classes yet.{" "}
          <Link href="/classes/new" className="font-medium text-brand-700 hover:text-brand-800">
            Create one
          </Link>
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {classes.map((c) => (
            <li key={c.id}>
              <Link href={`${classPath(c.courseId)}?period=${c.id}`} className="block px-5 py-4 hover:bg-slate-50" data-testid="dashboard-class">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="truncate font-medium text-slate-900">
                    {c.name}
                    {c.section && <span className="font-normal text-slate-500"> · {c.section}</span>}
                  </p>
                  <p className="shrink-0 text-sm font-semibold text-slate-900 tabular-nums">
                    {c.liveAssignments > 0 ? pct(c.averagePct ?? 0) : "—"}
                  </p>
                </div>
                {c.liveAssignments > 0 && (
                  <div className="mt-2.5">
                    <ProgressBar value={c.averagePct ?? 0} label={`${c.name}: average proficiency ${pct(c.averagePct ?? 0)}`} />
                  </div>
                )}
                <p className="mt-2 text-xs text-slate-500">
                  {plural(c.activeStudents, "student", "students")} · {c.liveAssignments} practice live
                  {c.liveAssignments > 0 && <> · {c.fullyMastered} fully proficient</>}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
