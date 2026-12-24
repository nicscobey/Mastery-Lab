import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { LocalTime } from "@/app/ui/local-time";
import { StatusBadge } from "@/app/ui/student-class-list";
import { getActivityLog } from "@/lib/activity";
import { requireClassTeacher } from "@/lib/class-access";
import { classPath, practicePath, practicePeriodPath, practiceStudentPath, studentPath } from "@/lib/paths";
import { findClassAssignment, getAssignment, practiceClassOf } from "@/lib/reviews";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/classes";

export const metadata: Metadata = {
  title: "Activity log",
};

export default function ActivityPage({
  params,
}: PageProps<"/classes/[id]/practice/[reviewId]/periods/[periodId]/students/[studentId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {params.then(({ id, reviewId, periodId, studentId }) => (
          <Activity courseId={id} reviewId={reviewId} classId={periodId} studentId={studentId} />
        ))}
      </Suspense>
    </main>
  );
}

const toneClass = {
  normal: "text-slate-700",
  good: "text-accent-700",
  bad: "text-red-700",
  warn: "font-medium text-amber-800",
};

function sinceStart(startedAt: string, at: string) {
  const s = Math.max(0, Math.round((Date.parse(at) - Date.parse(startedAt)) / 1000));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

async function Activity({
  courseId,
  reviewId,
  classId,
  studentId,
}: {
  courseId: string;
  reviewId: string;
  classId: string;
  studentId: string;
}) {
  const { teacherId } = await requireClassTeacher(courseId, "see");
  const [home, assignmentId] = await Promise.all([
    practiceClassOf(reviewId),
    findClassAssignment(teacherId, reviewId, classId),
  ]);
  const assignment = assignmentId ? await getAssignment(teacherId, assignmentId) : null;
  if (!home || !assignmentId || !assignment || !isUuid(studentId)) notFound();
  if (home !== courseId) redirect(practiceStudentPath(home, reviewId, classId, studentId));
  const className = assignment.classSection ? `${assignment.className} · ${assignment.classSection}` : assignment.className;
  const supabase = await createClient({ showTestStudent: true });
  const { data: student } = await supabase.from("profiles").select("display_name").eq("id", studentId).maybeSingle();
  if (!student) notFound();
  const sessions = await getActivityLog(assignmentId, studentId);

  return (
    <>
      <PageTop>
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
          <Link href={classPath(courseId)} className="font-medium hover:text-slate-900">
            {assignment.className}
          </Link>
          <span aria-hidden>/</span>
          <Link href={practicePath(courseId, reviewId)} className="font-medium hover:text-slate-900">
            {assignment.reviewTitle}
          </Link>
          <span aria-hidden>/</span>
          <Link href={practicePeriodPath(courseId, reviewId, classId)} className="font-medium hover:text-slate-900">
            {assignment.classSection ?? assignment.className}
          </Link>
        </nav>
        <h1 className="mt-1 page-title">{student.display_name}</h1>
        <p className="mt-1 text-slate-600">
          Activity log for {assignment.reviewTitle} in {className} · times are from the server&rsquo;s clock, shown in your time zone
        </p>
        <p className="mt-1 text-sm">
          <Link href={studentPath(courseId, studentId)} className="font-medium text-brand-700 hover:text-brand-800">
            All of {student.display_name}&rsquo;s work in this class
          </Link>
        </p>
      </PageTop>

      {sessions.length === 0 ? (
        <Card className="mt-6 p-6">
          <p className="text-sm text-slate-500">No practice sessions yet.</p>
        </Card>
      ) : (
        <div className="mt-6 space-y-6">
          {sessions.map((session, index) => (
            <Card key={session.id}>
              <div className="flex flex-wrap items-center justify-between gap-3 bar px-5 py-4">
                <div>
                  <h2 className="text-xl font-bold">
                    Session {sessions.length - index} · <LocalTime value={session.startedAt} />
                  </h2>
                  <p className="mt-0.5 text-sm text-slate-500" data-testid="session-summary">
                    {session.answered} answered, {session.correct} right
                    {session.voided > 0 && <>, {session.voided} voided</>}
                  </p>
                </div>
                {session.inactiveSince ? (
                  <StatusBadge tone="slate">
                    Inactive since <LocalTime value={session.inactiveSince} />
                  </StatusBadge>
                ) : session.status === "in_progress" ? (
                  <StatusBadge tone="amber">In progress</StatusBadge>
                ) : (
                  <StatusBadge tone="slate">Ended</StatusBadge>
                )}
              </div>
              <ol className="divide-y divide-slate-100 text-sm">
                {session.entries.map((e) => (
                  <li key={e.id} className="flex gap-4 px-5 py-2.5" data-testid="activity-entry">
                    <span className="w-12 shrink-0 font-mono text-slate-500 tabular-nums">
                      {sinceStart(session.startedAt, e.at)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className={toneClass[e.tone]}>{e.text}</p>
                      {e.question && e.kind !== "left" && e.kind !== "returned" && (
                        <p className="truncate text-xs text-slate-500">{e.question}</p>
                      )}
                    </div>
                    <span className="shrink-0 text-xs text-slate-400">
                      <LocalTime value={e.at} />
                    </span>
                  </li>
                ))}
              </ol>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
