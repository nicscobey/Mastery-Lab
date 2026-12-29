import Link from "next/link";
import { JOIN } from "@/lib/paths";
import { FullScreenNote, StartIfAble } from "@/app/ui/full-screen-need";
import { GuidedTour } from "@/app/ui/guided-tour";
import { DismissItem } from "@/app/ui/home/dismiss";
import { HomeColumns, HomePanel, RowList, rowLink } from "@/app/ui/home/panels";
import { StudentClassNews } from "@/app/ui/home/student-class-news";
import { AttendancePanel, ConductPanel } from "@/app/ui/record/panels";
import { JoinClassForm } from "@/app/ui/join-class-form";
import { KindIcon } from "@/app/ui/kind-tag";
import { LocalTime } from "@/app/ui/local-time";
import { Message } from "@/app/ui/message";
import { PageTop } from "@/app/ui/page-top";
import { QuietDay, StudentDayLine, StudentHomeDue } from "@/app/ui/student-home-due";
import { assignmentAction, workLine } from "@/app/ui/student-work";
import { ToastProvider } from "@/app/ui/toast";
import { STUDENT_HOME_TOUR } from "@/app/ui/tutorial-steps";
import { getMyClassNews } from "@/lib/class-news-data";
import { filesFor } from "@/lib/content-files-data";
import { getHomeDismissals, stillDismissed } from "@/lib/home-dismissals";
import { HOME_LIMITS } from "@/lib/home-items";
import { classColorHex } from "@/lib/student-home";
import { getMyScores, getStudentHome, type NewScore } from "@/lib/student-home-data";
import { getKeepPracticing, getStudentCourses, keepKey, type StudentAssignment, type StudentCourse } from "@/lib/student-pages-data";
import { getStudentRecord } from "@/lib/student-record-data";
import { getMyGroups } from "@/lib/my-groups-data";
import { pickTeamPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";
import { getCompletedTutorials } from "@/lib/tutorials";
import { isLesson } from "@/lib/lessons/kind";

// The student's Home (docs/home-news-design.md §5): what's open now and due
// next, then new scores, class news and their classes. Rendered inside the
// dashboard's <Suspense> boundary.
export async function StudentHome({ userId, displayName, note, testStudent = false }: { testStudent?: boolean; userId: string; displayName: string; note?: React.ReactNode }) {
  const [courses, keep, tutorials, scores, dismissals, posts, groups, record] = await Promise.all([
    getStudentCourses(userId),
    getKeepPracticing(userId),
    getCompletedTutorials(),
    getMyScores(),
    getHomeDismissals(),
    getMyClassNews(),
    getMyGroups(),
    getStudentRecord(userId),
  ]);
  const showing = posts.find((p) => p.showing && !p.seen);
  const [home, files] = await Promise.all([getStudentHome(userId, courses), createClient().then((s) => filesFor(s, showing?.html))]);
  const showTour = !tutorials.has("student_home");
  const steps = STUDENT_HOME_TOUR.filter((s) => s.target !== "continue" || keep.length > 0);
  const firstName = displayName.trim().split(/\s+/)[0] || displayName;
  const newScores = scores.filter((s) => !stillDismissed(dismissals, "score", s.key, s.at));

  return (
    <ToastProvider>
      <GuidedTour key={`student_home:${showTour}`} tourKey="student_home" steps={steps} show={showTour} />
      <PageTop>
        <h1 className="page-title">Hi, {firstName}</h1>
        {/* Two lines on a phone, always: the date comes in late, and what's under it mustn't move. */}
        <p className="mt-1 text-sm text-slate-600 max-sm:min-h-10">
          <StudentDayLine data={home} />
        </p>
      </PageTop>
      {note}
      {groups
        .filter((g) => g.picking && !g.group)
        .map((g) => (
          <Message key={g.setId} kind="info" className="mb-4" title={`Pick your team for ${g.name}`} testId="pick-team-note">
            <p>
              {g.course}, by <LocalTime value={g.pickUntil!} weekday />.{" "}
              <Link href={pickTeamPath(g.courseId, g.setId)} className="font-semibold underline underline-offset-2">
                Pick your team
              </Link>
            </p>
          </Message>
        ))}
      <QuietDay data={home} canPractice={keep.length > 0} />
      <HomeColumns
        main={
          <>
            <StudentHomeDue data={home} />
            <KeepPracticing items={keep.slice(0, HOME_LIMITS.practice)} />
            {/* What their observers see about them, so nothing there is a surprise. */}
            {record && <AttendancePanel record={record} student={null} order={7} />}
            {record?.conduct && <ConductPanel record={record} student={null} order={8} />}
          </>
        }
        side={
          <>
            <NewScores scores={newScores} />
            <StudentClassNews posts={posts} files={files} order={4} />
            <MyClasses courses={courses} canJoin={!testStudent} />
          </>
        }
      />
      {!testStudent && (
        <p className="mt-4 text-sm text-slate-600">
          Are you a teacher?{" "}
          <Link href="/invite" className="font-medium text-brand-700 underline underline-offset-2">
            Redeem a teacher invitation
          </Link>
          {courses.length === 0 && (
            <>
              {" "}
              · Following a student?{" "}
              <Link href={JOIN} className="font-medium text-brand-700 underline underline-offset-2" data-testid="parent-way-in">
                Enter an invitation code
              </Link>
            </>
          )}
        </p>
      )}
    </ToastProvider>
  );
}

/** Practice or a lab they were in the middle of. */
function KeepPracticing({ items }: { items: StudentAssignment[] }) {
  if (items.length === 0) return null;
  return (
    <HomePanel title="Keep practicing" order={5} testId="continue" tour="continue">
      <RowList>
        {items.map((a) => (
          <li key={keepKey(a)} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            <div className="flex min-w-0 flex-1 basis-52 gap-3">
              <span className="pt-0.5 text-navy">
                <KindIcon kind={isLesson(a.lab?.labId) ? "lesson" : a.kind} />
              </span>
              <div className="min-w-0">
                <Link href={assignmentAction(a).page} className={rowLink}>
                  {a.title}
                </Link>
                <p className="mt-0.5 text-slate-600">
                  {a.className} · {workLine(a)}
                  {a.dueAt && (
                    <>
                      {" "}
                      · due <LocalTime value={a.dueAt} monthDay />
                    </>
                  )}
                </p>
                <FullScreenNote required={a.fullScreen} className="mt-0.5" />
              </div>
            </div>
            <div className="flex gap-2 max-sm:ml-8">
              <StartIfAble required={a.fullScreen}>
                <Link href={assignmentAction(a).href} className="btn btn-plain" aria-label={`Continue: ${a.title}`}>
                  Continue
                </Link>
              </StartIfAble>
              <DismissItem kind="practice" id={keepKey(a)} name={a.title} small={false} />
            </div>
          </li>
        ))}
      </RowList>
    </HomePanel>
  );
}

function NewScores({ scores }: { scores: NewScore[] }) {
  if (scores.length === 0) return null;
  const more = scores.slice(HOME_LIMITS.scores);
  return (
    <HomePanel title="New scores and feedback" order={3} testId="new-results">
      <ScoreRows scores={scores.slice(0, HOME_LIMITS.scores)} />
      {more.length > 0 && (
        <details className="border-t border-itemline">
          <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold text-brand-700 underline underline-offset-2">{more.length} more</summary>
          <ScoreRows scores={more} />
        </details>
      )}
    </HomePanel>
  );
}

function ScoreRows({ scores }: { scores: NewScore[] }) {
  return (
    <RowList>
      {scores.map((s) => (
        <li key={s.key} className="flex items-start gap-3 px-4 py-3" data-testid="new-result">
          <span className="pt-0.5 text-navy">
            <KindIcon kind={s.kind} />
          </span>
          <div className="min-w-0 flex-1">
            <Link href={s.href} className={rowLink}>
              {s.title}
            </Link>
            <p className="mt-0.5 text-slate-600">{s.feedback ? `${s.teacher} gave you feedback` : s.hasNote ? `Your score is ready, and ${s.teacher} left you a note` : "Your score is ready"}</p>
          </div>
          <DismissItem kind="score" id={s.key} name={s.title} />
        </li>
      ))}
    </RowList>
  );
}

function MyClasses({ courses, canJoin }: { courses: StudentCourse[]; canJoin: boolean }) {
  return (
    <HomePanel title="My classes" order={6} tour="my-classes">
      <RowList>
        {courses.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-4 py-2.5" data-testid="student-class-card">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: classColorHex(c.color) }} data-testid="class-color" data-color={c.color} />
            <span className="min-w-0 flex-1">
              <Link href={`/classes/${c.id}`} className={rowLink}>
                {c.name}
              </Link>
              <span className="block text-slate-600">{[c.periodLabel, c.units.find((u) => u.id === c.currentUnitId)?.title].filter(Boolean).join(" · ")}</span>
            </span>
          </li>
        ))}
      </RowList>
      {canJoin && (
        <details className={courses.length > 0 ? "border-t border-slate-200" : ""} open={courses.length === 0 || undefined} data-tour="join-class">
          <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold text-brand-700 underline underline-offset-2">Join a class</summary>
          <div className="px-4 pb-4">
            <p className="mb-3 text-sm text-slate-600">Enter the 8-character code from your teacher.</p>
            <JoinClassForm />
          </div>
        </details>
      )}
    </HomePanel>
  );
}
