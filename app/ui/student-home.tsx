import Link from "next/link";
import { Card } from "@/app/ui/card";
import { JoinClassForm } from "@/app/ui/join-class-form";
import { StudentClassList } from "@/app/ui/student-class-list";
import { getStudentClasses } from "@/lib/classes";
import { getMyAssignments, type MyAssignment } from "@/lib/practice";
import { ChevronRightIcon } from "@/app/ui/icons";
import { LocalTime } from "@/app/ui/local-time";
import { ProgressBar } from "@/app/ui/progress-bar";
import { ModeBadge } from "@/app/ui/review-status";
import { GuidedTour } from "@/app/ui/guided-tour";
import { STUDENT_HOME_TOUR } from "@/app/ui/tutorial-steps";
import { getCompletedTutorials } from "@/lib/tutorials";

// Rendered inside the dashboard's <Suspense> boundary.
export async function StudentHome({
  userId,
  displayName,
}: {
  userId: string;
  displayName: string;
}) {
  const [classes, assignments, tutorials] = await Promise.all([
    getStudentClasses(userId),
    getMyAssignments(),
    getCompletedTutorials(),
  ]);
  const showTour = !tutorials.has("student_home");

  return (
    <>
      <GuidedTour key={`student_home:${showTour}`} tourKey="student_home" steps={STUDENT_HOME_TOUR} show={showTour} />
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
        Welcome, {displayName}
      </h1>
      <p className="mt-2 max-w-xl text-slate-600">
        Practice until you&rsquo;re proficient in every objective.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <div data-tour="my-assignments">
            <Card title="Your assignments">
              <AssignmentCards assignments={assignments} />
            </Card>
          </div>
          <div data-tour="my-classes">
            <Card title="Your classes">
              <StudentClassList classes={classes} />
            </Card>
          </div>
        </div>

        <div className="space-y-6">
          <div data-tour="join-class">
          <Card className="p-6">
            <h2 className="text-base font-semibold text-slate-900">Join a class</h2>
            <p className="mt-1 mb-4 text-sm text-slate-600">
              Enter the 8-character code from your teacher.
            </p>
            <JoinClassForm />
          </Card>
          </div>
          <Card className="p-6">
            <h2 className="text-base font-semibold text-slate-900">
              Are you a teacher?
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Teacher accounts are by invitation. If you received an invitation
              code, redeem it to unlock teacher tools.
            </p>
            <Link
              href="/invite"
              className="mt-4 inline-block text-sm font-medium text-brand-700 hover:text-brand-800"
            >
              Redeem a teacher invitation &rarr;
            </Link>
          </Card>
        </div>
      </div>
    </>
  );
}

export function AssignmentCards({
  assignments,
  emptyText = "Nothing to practice yet. Assignments from your teachers will appear here.",
}: {
  assignments: MyAssignment[];
  emptyText?: string;
}) {
  if (assignments.length === 0) {
    return <p className="px-5 py-6 text-sm text-slate-500">{emptyText}</p>;
  }
  return (
    <ul className="divide-y divide-slate-100">
      {assignments.map((a) => (
        <li key={a.id}>
          <Link href={`/assignments/${a.id}`} className="block px-5 py-4 hover:bg-slate-50" data-testid="my-assignment">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-medium text-slate-900">{a.reviewTitle}</p>
                <p className="mt-0.5 text-sm text-slate-500">
                  {a.className}
                  {a.dueAt && (
                    <>
                      {" "}
                      · due <LocalTime value={a.dueAt} />
                    </>
                  )}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {a.finalized && a.effectivePct !== null && (
                  <span className="text-xs font-semibold text-slate-700">Grade {Math.round(a.effectivePct)}%</span>
                )}
                {a.inProgressAttemptId && (
                  <span className="text-xs font-medium text-brand-700">In progress</span>
                )}
                <ModeBadge mode={a.mode} />
                <ChevronRightIcon className="size-4 text-slate-400" />
              </div>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <div className="flex-1">
                <ProgressBar value={a.currentPct} label={`${a.reviewTitle}: ${Math.round(a.currentPct)}% proficient`} />
              </div>
              <span className="w-10 text-right text-sm font-medium text-slate-700 tabular-nums">
                {Math.round(a.currentPct)}%
              </span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
