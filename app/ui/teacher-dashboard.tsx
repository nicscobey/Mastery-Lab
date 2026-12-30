import Link from "next/link";
import { NewClasses } from "@/app/ui/home/new-classes";
import { Card } from "@/app/ui/card";
import { FindBox } from "@/app/ui/find-box";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { GuidedTour } from "@/app/ui/guided-tour";
import { NeedsAttention } from "@/app/ui/home/attention";
import { MovedToYou } from "@/app/ui/home/moved-classes";
import { EmptyLine, HomeColumns, HomePanel, SeeAll, rowLink } from "@/app/ui/home/panels";
import { HappeningNow } from "@/app/ui/home/happening-now";
import { ComingUp } from "@/app/ui/home/teacher-work";
import { Greeting, PostedAt } from "@/app/ui/home/times";
import { DayLine, TodayPanel } from "@/app/ui/home/today";
import { PlusIcon } from "@/app/ui/icons";
import { COULD_NOT_CHECK, GradeRows } from "@/app/ui/needs-grading";
import { PageTop } from "@/app/ui/page-top";
import { SchoolCalendarAttention } from "@/app/ui/school-calendar-attention";
import { ToastProvider } from "@/app/ui/toast";
import { ShareToGrade, ToGradeCount } from "@/app/ui/to-grade-count";
import { TEACHER_HOME_TOUR } from "@/app/ui/tutorial-steps";
import { getMovedClasses } from "@/lib/admin-classes-data";
import { andList, postClasses, type TeacherPost } from "@/lib/class-news";
import { getTeacherPosts } from "@/lib/class-news-data";
import { getTeacherSetup, type TeacherSetup } from "@/lib/dashboard";
import { HomeWaiting } from "@/app/ui/waiting-to-get-in";
import { getWaiting } from "@/lib/waiting";
import { HOME_LIMITS, comingUp, isLive } from "@/lib/home-items";
import { waitingBy } from "@/lib/needs-grading";
import { getWorkToGrade } from "@/lib/needs-grading-data";
import { NEEDS_GRADING, classNewsPath, classMaterialsPath, editClassNewsPath, newClassNewsPath, newPracticePath } from "@/lib/paths";
import { getReportedQuestions } from "@/lib/help-data";
import { getDatedWork, getHomeGrading, getNeedsAttention, getTeacherDay, type GradingRow } from "@/lib/teacher-home-data";
import { getCompletedTutorials } from "@/lib/tutorials";

// The teacher's Home (docs/home-news-design.md §2): what's happening now and
// today, then what's waiting for them. Each group shows a few and "See all".
// Rendered inside Home's <Suspense> boundary.
export async function TeacherDashboard({ userId, displayName, note }: { userId: string; displayName: string; note?: React.ReactNode }) {
  const [setup, tutorials, day, work, toGrade, grading, attention, news, reported, moved, waiting] = await Promise.all([
    getTeacherSetup(userId),
    getCompletedTutorials(),
    getTeacherDay(),
    getDatedWork(),
    getWorkToGrade(),
    getHomeGrading(),
    getNeedsAttention(),
    getTeacherPosts(),
    getReportedQuestions(),
    getMovedClasses(),
    getWaiting(),
  ]);
  const showTour = !tutorials.has("teacher_home");
  // Practice and skills are made inside a class: with one class, go straight there.
  const courseIds = [...new Set(day.map((p) => p.courseId))];
  // A class to help with can be all they have: Home is about it then, not about setting one up.
  const hasClass = setup.hasClass || day.length > 0;
  const onlyClass = courseIds.length === 1 ? courseIds[0] : null;
  const now = new Date().getTime();

  return (
    <ToastProvider>
      <GuidedTour key={`teacher_home:${showTour}`} tourKey="teacher_home" steps={TEACHER_HOME_TOUR} show={showTour} />
      <PageTop>
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
          <div>
            <Greeting name={displayName} />
            <p className="mt-1 text-sm text-slate-600">
              <DayLine periods={day} />
            </p>
          </div>
          {hasClass && <FindBox className="w-full sm:w-80 xl:w-96" />}
          <div className="flex flex-wrap gap-2">
            {hasClass && (
              <Link href={newClassNewsPath()} className={secondaryButtonClass}>
                Post class news
              </Link>
            )}
            <Link href={onlyClass ? newPracticePath(onlyClass) : "/classes?choose=practice"} className={primaryButtonClass} data-tour="create-review">
              <PlusIcon className="size-4" />
              New practice
            </Link>
          </div>
        </div>
      </PageTop>

      {waiting && <HomeWaiting initial={waiting} watch={work.some((w) => isLive(w, now))} />}
      {note}
      <MovedToYou moves={moved} waiting={toGrade && waitingBy(toGrade, "courseId")} />
      <NewClasses userId={userId} />
      {(setup.hasClass || !hasClass) && <GettingStarted setup={setup} onlyClass={onlyClass} />}
      {toGrade && <ShareToGrade byClass={waitingBy(toGrade, "courseId")} />}
      <SchoolCalendarAttention teacherId={userId} />
      {hasClass && (
        <HomeColumns
          main={
            <>
              <HappeningNow work={work.filter((w) => isLive(w, now))} order={1} />
              <TodayPanel periods={day} work={work} order={2} />
              <HomeGrading rows={grading} />
              <ComingUp items={comingUp(work, now)} order={5} />
            </>
          }
          side={
            <>
              <NeedsAttention
                rows={attention.rows}
                reported={reported && reported.filter((q) => !q.dismissed)}
                dismissed={attention.dismissed.length + (reported ?? []).filter((q) => q.dismissed).length}
                order={4}
              />
              <LatestNews posts={news.posts} />
            </>
          }
        />
      )}
    </ToastProvider>
  );
}

function HomeGrading({ rows }: { rows: GradingRow[] | null }) {
  const shown = (rows ?? []).filter((r) => !r.dismissedId);
  const dismissed = (rows ?? []).length - shown.length;
  return (
    <HomePanel title="Needs grading" count={<ToGradeCount count={shown.reduce((n, r) => n + r.waiting, 0)} />} order={3} testId="needs-grading">
      {rows === null ? <EmptyLine>{COULD_NOT_CHECK}</EmptyLine> : shown.length === 0 ? <EmptyLine>Nothing to grade right now.</EmptyLine> : <GradeRows items={shown.slice(0, HOME_LIMITS.grading)} />}
      {shown.length > HOME_LIMITS.grading ? (
        <SeeAll href={NEEDS_GRADING}>See all {shown.length}</SeeAll>
      ) : (
        dismissed > 0 && <SeeAll href={NEEDS_GRADING}>See what you dismissed</SeeAll>
      )}
    </HomePanel>
  );
}

/** The newest post showing now. */
function LatestNews({ posts }: { posts: TeacherPost[] }) {
  const latest = posts.find((p) => p.showing);
  return (
    <HomePanel title="Class news" order={6} testId="home-class-news">
      {latest ? (
        <div className="px-4 py-3 text-sm">
          <Link href={editClassNewsPath(latest.id)} className={rowLink}>
            {latest.title}
          </Link>
          <p className="mt-0.5 text-slate-600">
            {andList(postClasses(latest.periods))} · <PostedAt at={latest.appearsAt!} />
          </p>
        </div>
      ) : (
        <EmptyLine>Nothing is showing to students right now.</EmptyLine>
      )}
      {posts.length > 0 && <SeeAll href={classNewsPath()}>See all class news</SeeAll>}
    </HomePanel>
  );
}

function GettingStarted({ setup, onlyClass }: { setup: TeacherSetup; onlyClass: string | null }) {
  const inClass = (show: "practice" | "skills") => (onlyClass ? classMaterialsPath(onlyClass, { kind: show }) : "/classes");
  const steps = [
    { done: setup.hasClass, label: "Ask your school’s admin to add your classes", href: "/classes" },
    { done: setup.hasReadyObjective, label: "Add at least 10 active questions to a skill", href: inClass("skills") },
    { done: setup.hasPublishedReview, label: "Build and publish a practice", href: inClass("practice") },
    { done: setup.hasAssignment, label: "Assign the practice to a period", href: inClass("practice") },
  ];
  if (steps.every((s) => s.done)) return null;
  return (
    <Card className="mb-4 p-5">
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
