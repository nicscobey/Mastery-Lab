import { LateClosedNote } from "@/app/ui/excused-note";
import { isLateClosed } from "@/lib/semester-close-data";
import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { LinkedResourceLine } from "@/app/ui/linked-resources";
import { resourcesBeside, type LinkedResource } from "@/lib/resources-data";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { StatusBadge } from "@/app/ui/student-class-list";
import { LabPicture } from "@/app/ui/labs/lab-picture";
import { AttemptStatus, scoreText } from "@/app/ui/labs/attempt-status";
import { LabStartPanel, type InProgress } from "@/app/ui/labs/lab-start-panel";
import { ItemSteps, endedClassOf } from "@/app/ui/student-item-steps";
import { requireUser } from "@/lib/auth";
import { classWorkPath } from "@/lib/paths";
import { isUuid } from "@/lib/classes";
import { formatScore } from "@/lib/lab-grades";
import type { EndedClass } from "@/lib/student-pages-data";
import { createClient } from "@/lib/supabase/server";
import { getMyLabAttempts, type LabAttemptRow } from "@/lib/labs/attempts";
import { LessonInside, lessonLine } from "@/app/ui/lessons/lesson-info";
import { LessonStart, LessonTries } from "@/app/ui/lessons/lesson-start";
import { getLesson, isLesson } from "@/lib/lessons/catalog";
import { isReadLab } from "@/lib/labs/read";
import { getLab, labRunHref, MODE_NAMES, reportHref } from "@/lib/labs/registry";

export async function generateMetadata({ params }: PageProps<"/labs/[labId]">): Promise<Metadata> {
  return { title: getLesson((await params).labId)?.name ?? "Lab" };
}

// A lab's page (docs/labs-dashboard-design.md): about the lab, the start
// panel, and the student's own attempts. The lab opens full screen from here.
// Students need ?assignment= (phase 7), a lab assignment open to them: guided
// only, its own attempts. A teacher previews from here.
export default function LabPage({ params, searchParams }: PageProps<"/labs/[labId]">) {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ labId }, query]) => (
          <LabDetail labId={labId} assignmentParam={typeof query.assignment === "string" ? query.assignment : null} />
        ))}
      </Suspense>
    </main>
  );
}

type AssignedLab = {
  id: string;
  courseId: string;
  className: string;
  graded: boolean;
  /** Graded on completion: handing it in by the due date is the grade. */
  completion: boolean;
  dueAt: string | null;
  status: string;
  excused: boolean;
  /** What it's worth in the class grade. */
  points: number | null;
  /** Its semester is closed to late work. */
  lateClosed: boolean;
  bestPct: number | null;
  /** Its class has ended. */
  ended: EndedClass | null;
  /** Visible resources shown with it (R3). */
  resources: LinkedResource[];
};

/** The student's assignment for this lab, if it's open to them. */
async function assignedLab(labId: string, id: string): Promise<AssignedLab | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("my_lab_assignments")
    .select("lab_assignment_id, activity_id, course_id, graded, completion, effective_due_at, status, best_pct, excused")
    .eq("lab_assignment_id", id)
    .eq("lab_id", labId)
    .maybeSingle();
  if (error) throw new Error("Could not load this lab.");
  if (!data) return null;
  const [course, resources, lateClosed, ended, worth] = await Promise.all([
    supabase.from("courses").select("name").eq("id", data.course_id).maybeSingle(),
    resourcesBeside(supabase, "id", data.activity_id as string),
    data.graded ? isLateClosed(id) : false,
    endedClassOf({ kind: "lab", id }),
    isLesson(labId) && data.graded ? supabase.from("activities").select("points").eq("id", data.activity_id).maybeSingle() : null,
  ]);
  return {
    id: data.lab_assignment_id as string,
    courseId: data.course_id as string,
    className: (course.data?.name as string | undefined) ?? "your class",
    graded: Boolean(data.graded),
    completion: Boolean(data.completion),
    dueAt: (data.effective_due_at as string | null) ?? null,
    status: data.status as string,
    excused: data.excused === true,
    points: worth?.data ? Number(worth.data.points) : null,
    lateClosed: lateClosed || ended !== null,
    ended,
    bestPct: data.best_pct === null ? null : Number(data.best_pct),
    resources,
  };
}

/** What the assignment banner tells the student (lab MVP: completion labs, and Late instead of Missing). */
function bannerText(a: AssignedLab, read: boolean): string {
  if (a.excused) return "Your teacher excused you from this lab: it won't count toward your grade, and there's nothing to hand in.";
  const late = "Your teacher will see it was late and decide how it counts.";
  if (a.ended) {
    if (a.bestPct !== null) return `Your best score was ${formatScore(a.bestPct)}. Your reports are below.`;
    return ["done", "late", "score_pending", "late_score_pending"].includes(a.status) ? "You handed it in. Your reports are below." : "You didn’t hand it in.";
  }
  switch (a.status) {
    case "score_pending":
      return read ? "You've handed it in. Your score will show here once your teacher has read your proof." : "You've handed it in. Your score will show here soon.";
    case "late_score_pending":
      return read
        ? `You handed it in after the due date. Your score will show here once your teacher has read your proof. ${late}`
        : `You handed it in after the due date. Your score will show here soon. ${late}`;
    case "late":
      return `You handed it in after the due date. ${late}`;
    case "missing":
      return a.graded
        ? "This lab is past due. You can still do it and hand it in; your teacher will see it was late."
        : "This lab is past due. You can still do it, and your teacher will see it.";
  }
  if (a.completion) {
    return a.status === "done"
      ? "You've handed it in: that's full credit. You can try again to practice."
      : "Graded on completion: hand it in by the due date for full credit.";
  }
  if (a.bestPct !== null) return `You've handed it in. Your best score is ${formatScore(a.bestPct)}. You can try again to improve it.`;
  if (read) {
    return a.graded
      ? "Solve the case and hand in your proof. Your teacher reads it, and your best score counts."
      : "Solve the case and hand in your proof for your teacher to read. It doesn't count for a grade.";
  }
  return a.graded
    ? "Do it in guided mode and hand in your results sheet. Your best score counts."
    : "Do it in guided mode and hand in your results sheet. It doesn't count for a grade.";
}

async function LabDetail({ labId, assignmentParam }: { labId: string; assignmentParam: string | null }) {
  const user = await requireUser();
  const lab = getLab(labId);
  // Coming-soon labs are shown to teachers only.
  if (!lab || (lab.status !== "available" && !user.isTeacher)) notFound();
  const wanted = !user.isTeacher && lab.status === "available" && assignmentParam && isUuid(assignmentParam) ? assignmentParam : null;
  const [assignment, allAttempts] = await Promise.all([
    wanted ? assignedLab(lab.id, wanted) : null,
    user.isTeacher || lab.status !== "available" ? [] : getMyLabAttempts(user.id),
  ]);
  const ofLab = allAttempts.filter((a) => a.labId === lab.id);
  // Students do only the labs their teacher assigns: without an open
  // assignment there's no lab here, just the reports of work already handed in.
  if (!user.isTeacher && !user.isAdmin && !assignment) {
    return <NotAssigned name={lab.name} labId={lab.id} closed={wanted !== null} attempts={ofLab.filter((a) => a.status === "handed_in")} />;
  }
  // The assigned lab lists that assignment's attempts.
  const attempts = assignment ? ofLab.filter((a) => a.assignmentId === assignment.id) : ofLab;
  const lesson = getLesson(lab.id);
  if (lesson && assignment) return <LessonStart lesson={lesson} assignment={assignment} attempts={attempts} />;
  if (lesson) {
    return (
      <>
        <PageTop>
          <Link href="/library" className="text-sm font-medium text-slate-600 hover:text-slate-900">
            &larr; Library
          </Link>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="page-title">{lesson.name}</h1>
              <p className="mt-1 text-sm text-slate-600">Lesson · {lessonLine(lesson)}</p>
            </div>
            <a href={labRunHref(lesson.id, "guided", { preview: true })} className={secondaryButtonClass} data-testid="lab-preview">
              Play it
            </a>
          </div>
        </PageTop>
        <LessonInside lesson={lesson} />
      </>
    );
  }
  const resumable = assignment ? attempts : attempts.filter((a) => a.assignmentId === null);
  const inProgress: InProgress = {};
  for (const a of resumable) {
    if (a.status === "in_progress" && !inProgress[a.mode]) inProgress[a.mode] = { number: a.number, label: a.progress.label };
  }
  // The mode chosen first: that of the attempt the student last worked on.
  const initialMode = resumable.find((a) => a.status === "in_progress")?.mode;

  return (
    <>
      <PageTop>
        {assignment ? (
          <Link href={classWorkPath(assignment.courseId)} className="text-sm font-medium text-slate-600 hover:text-slate-900">
            &larr; {assignment.className}
          </Link>
        ) : (
          <Link href={user.isTeacher ? "/library" : "/classes"} className="text-sm font-medium text-slate-600 hover:text-slate-900">
            &larr; {user.isTeacher ? "Library" : "Classes"}
          </Link>
        )}
        <p className="mt-2 flex items-center gap-2 text-xs font-medium text-brand-700">
          {lab.unit}
          {lab.status === "coming_soon" && <StatusBadge tone="slate">Coming soon</StatusBadge>}
        </p>
        <h1 className="mt-1 page-title">{lab.name}</h1>
      </PageTop>
      {assignment && (
        <div className="mt-4 rounded-xl border border-brand-200 bg-brand-50 px-5 py-4 text-sm text-slate-700" data-testid="lab-assignment-banner">
          <p className="font-semibold text-slate-900">
            Assignment from {assignment.className}
            {assignment.excused ? " · Excused" : assignment.completion ? " · Graded on completion" : assignment.graded ? " · Graded" : " · Not graded"}
            {assignment.dueAt && (
              <>
                {" "}
                · due <LocalTime value={assignment.dueAt} />
              </>
            )}
          </p>
          <p className="mt-1">{bannerText(assignment, isReadLab(lab.id))}</p>
          <LinkedResourceLine kind="lab" resources={assignment.resources} className="mt-1" />
        </div>
      )}
      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_24rem]">
        <div>
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <LabPicture lab={lab} className="h-44" />
          </div>
          <p className="mt-5 max-w-2xl text-slate-700">{user.isTeacher ? lab.teacherSummary : lab.story}</p>
          {user.isTeacher && lab.story && <p className="mt-3 max-w-2xl text-slate-600">Students read: “{lab.story}”</p>}
          <p className="mt-3 text-sm text-slate-600">
            About {lab.minutes} minutes · {lab.trials}
            {user.isTeacher && lab.standards.length > 0 && ` · ${lab.standards.join(", ")}`}
          </p>
          {lab.steps.length > 0 && (
            <>
              <h2 className="mt-6 text-lg font-semibold text-slate-900">What you&apos;ll do</h2>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-slate-700">
                {lab.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </>
          )}
        </div>
        <aside>
          {assignment?.excused ? (
            <Card className="p-5">
              <p className="text-sm text-slate-700" data-testid="lab-excused">
                You&apos;re excused, so there&apos;s nothing to do here. To try the lab anyway,{" "}
                <Link href={`/labs/${lab.id}`} className="font-medium text-brand-700 hover:text-brand-800">
                  do it on your own
                </Link>
                .
              </p>
            </Card>
          ) : assignment?.lateClosed ? (
            <Card className="p-5">
              <LateClosedNote what="hand this lab in" ended={assignment.ended} />
              <p className="mt-3 text-sm text-slate-700" hidden={assignment.ended !== null}>
                You can still{" "}
                <Link href={`/labs/${lab.id}`} className="font-medium text-brand-700 hover:text-brand-800">
                  do it on your own
                </Link>
                .
              </p>
            </Card>
          ) : lab.status === "available" ? (
            <Card className="p-5">
              <LabStartPanel
                labId={lab.id}
                modes={assignment ? lab.modes.filter((m) => m === "guided") : lab.modes}
                audience={user.isTeacher ? "teacher" : "student"}
                inProgress={inProgress}
                initialMode={initialMode}
                assignment={assignment?.id ?? null}
                phone={lab.phone}
                guidedText={lab.guidedText}
              />
            </Card>
          ) : (
            <Card className="p-5">
              <p className="text-sm text-slate-700">This lab isn&apos;t ready yet. Students don&apos;t see it until it is.</p>
              {user.isTeacher && lab.preview && (
                <>
                  <p className="mt-3 text-sm text-slate-700">You can try it now. A preview is never saved.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {lab.modes.map((m) => (
                      <a key={m} href={labRunHref(lab.id, m, { preview: true })} className={secondaryButtonClass} data-testid={`lab-preview-${m}`}>
                        Preview {m === "guided" ? "Guided" : "Free play"}
                      </a>
                    ))}
                  </div>
                </>
              )}
            </Card>
          )}
        </aside>
      </div>

      {!user.isTeacher && lab.status === "available" && <YourAttempts labId={lab.id} attempts={attempts} showAssigned={!assignment} />}
      {assignment && <ItemSteps here={{ kind: "lab", id: assignment.id }} />}
    </>
  );
}

/** A student at a lab their teacher hasn't assigned them, or not any more. */
function NotAssigned({ name, labId, closed, attempts }: { name: string; labId: string; closed: boolean; attempts: LabAttemptRow[] }) {
  const what = isLesson(labId) ? "lesson" : "lab";
  return (
    <>
      <PageTop>
        <Link href="/classes" className="text-sm font-medium text-slate-600 hover:text-slate-900">
          &larr; Classes
        </Link>
        <h1 className="mt-1 page-title">{name}</h1>
      </PageTop>
      <Card className="mt-6 p-5">
        <p className="text-slate-700" data-testid="lab-not-assigned">
          {closed
            ? `This ${what} isn’t open to you right now. If you still need to do it, ask your teacher.`
            : `Your teacher hasn’t opened this ${what} for you. The ${what}s your teacher assigns are on Home and in your class.`}
        </p>
      </Card>
      {attempts.length > 0 &&
        (isLesson(labId) ? (
          <div className="mt-6">
            <LessonTries lessonId={labId} done={attempts} />
          </div>
        ) : (
          <YourAttempts labId={labId} attempts={attempts} showAssigned />
        ))}
    </>
  );
}

function YourAttempts({ labId, attempts, showAssigned }: { labId: string; attempts: LabAttemptRow[]; showAssigned: boolean }) {
  return (
    <Card title="Your attempts" className="mt-10">
      {attempts.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-600">You haven&apos;t started this lab yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100" data-testid="your-attempts">
          {[...attempts]
            .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
            .map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-semibold text-slate-900">Attempt {a.number}</span>
                  {!isReadLab(a.labId) && <span className="text-slate-600">{MODE_NAMES[a.mode]}</span>}
                  <span className="text-slate-600">
                    <LocalTime value={a.startedAt} dateOnly />
                  </span>
                  <AttemptStatus attempt={a} />
                  {showAssigned && a.assignmentId && <span className="text-xs font-medium text-brand-700">Assigned</span>}
                </div>
                <div className="flex items-center gap-4">
                  {a.status === "handed_in" && <span className="font-semibold text-slate-900">{scoreText(a)}</span>}
                  {a.status === "handed_in" && (
                    <Link href={reportHref(labId, a.id)} className="font-medium text-brand-700 hover:text-brand-900">
                      View report
                    </Link>
                  )}
                </div>
              </li>
            ))}
        </ul>
      )}
    </Card>
  );
}
