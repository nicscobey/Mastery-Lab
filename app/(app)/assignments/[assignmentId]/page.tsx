import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { AssignmentSettingsForm, ExtendDeadlineForm, PracticeDueForm } from "@/app/ui/assignment-forms";
import { Card } from "@/app/ui/card";
import { LocalTime } from "@/app/ui/local-time";
import { ModeBadge } from "@/app/ui/review-status";
import { StatusBadge } from "@/app/ui/student-class-list";
import { assignmentAction } from "@/lib/assignment-actions";
import { requireUser } from "@/lib/auth";
import { PracticeOverview } from "@/app/ui/practice-overview";
import { getPracticeOverview } from "@/lib/practice";
import { getAssignment } from "@/lib/reviews";
import { getAssignmentStudents } from "@/lib/dashboard";
import { getGradebook } from "@/lib/grading";
import { Gradebook } from "@/app/ui/gradebook";
import { StudentProgressTable } from "@/app/ui/student-progress-table";

export const metadata: Metadata = {
  title: "Assignment",
};

export default function AssignmentPage({ params }: PageProps<"/assignments/[assignmentId]">) {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<div className="h-64 rounded-xl border border-slate-200 bg-white" />}>
        {params.then(({ assignmentId }) => (
          <Assignment assignmentId={assignmentId} />
        ))}
      </Suspense>
    </main>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:gap-4">
      <dt className="w-44 shrink-0 text-sm text-slate-500">{label}</dt>
      <dd className="text-sm text-slate-900">{children}</dd>
    </div>
  );
}

// The owning teacher manages the assignment; an enrolled student practices it.
// (A teacher can also be enrolled as a student in someone else's class.)
async function Assignment({ assignmentId }: { assignmentId: string }) {
  const user = await requireUser();
  const a = user.isTeacher ? await getAssignment(user.id, assignmentId) : null;
  if (!a) {
    const overview = await getPracticeOverview(user.id, assignmentId);
    if (!overview) notFound();
    return <PracticeOverview overview={overview} />;
  }
  const [students, gradebook] = await Promise.all([
    getAssignmentStudents(a.id, a.classId),
    a.mode === "graded" ? getGradebook(a.id, a.classId) : Promise.resolve(null),
  ]);
  const act = (op: "archive" | "unarchive" | "delete") => assignmentAction.bind(null, op, a.id, a.classId, a.reviewId);
  const className = a.classSection ? `${a.className} · ${a.classSection}` : a.className;

  return (
    <>
      <p className="text-sm text-slate-600">
        <Link href={`/classes/${a.classId}`} className="font-medium hover:text-slate-900">
          {className}
        </Link>{" "}
        ·{" "}
        <Link href={`/reviews/${a.reviewId}`} className="font-medium hover:text-slate-900">
          {a.reviewTitle}
        </Link>
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{a.reviewTitle}</h1>
        <ModeBadge mode={a.mode} />
        {!a.live && <StatusBadge tone="slate">Archived</StatusBadge>}
      </div>
      <p className="mt-1 text-slate-600">Assigned to {className}</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <Card title="Details">
            <dl className="divide-y divide-slate-100 px-5 py-1">
              <Row label="Type">
                {a.mode === "graded" ? "Graded: grades are finalized after the deadline" : "Practice: no grade"}
              </Row>
              <Row label="Opens">
                <LocalTime value={a.opensAt} />
              </Row>
              <Row label={a.mode === "graded" ? "Deadline" : "Due"}>
                {a.dueAt ? <LocalTime value={a.dueAt} /> : "No due date"}
                {a.mode === "graded" && a.originalDueAt && a.originalDueAt !== a.dueAt && (
                  <span className="text-slate-500">
                    {" "}
                    (originally <LocalTime value={a.originalDueAt} />)
                  </span>
                )}
              </Row>
              <Row label="Questions per attempt">{a.questionsPerAttempt}</Row>
              <Row label="Objectives">
                <ol className="list-decimal space-y-0.5 pl-5">
                  {a.objectives.map((o) => (
                    <li key={o.id}>{o.code ? `${o.code} · ${o.title}` : o.title}</li>
                  ))}
                </ol>
              </Row>
              <Row label="Question pool">{a.activePoolSize} active questions</Row>
              {a.mode === "graded" && (
                <Row label="Extensions">
                  {a.classExtensionCount} class-wide, {a.individualExtensionCount} individual
                </Row>
              )}
            </dl>
          </Card>

          {gradebook && (
            <Card title="Grades" description="Finalize after each student's deadline. Extensions and adjustments are recorded with your reason.">
              <Gradebook assignmentId={a.id} data={gradebook} />
            </Card>
          )}

          <Card
            title="Student progress"
            description="Mastery = objectives mastered ÷ objectives assigned. Updates as students practice."
          >
            <StudentProgressTable rows={students} objectiveCount={a.objectiveCount} graded={a.mode === "graded"} />
          </Card>

          {a.classExtensions.length > 0 && (
            <Card title="Deadline changes" description="Only you can see the reasons.">
              <ul className="divide-y divide-slate-100">
                {a.classExtensions.map((c, i) => (
                  <li key={i} className="px-5 py-3 text-sm">
                    <p className="text-slate-900">
                      <LocalTime value={c.previousDueAt} /> → <LocalTime value={c.newDueAt} />
                    </p>
                    <p className="mt-0.5 text-slate-600">{c.reason}</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Changed <LocalTime value={c.changedAt} />
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          {a.live && (
            <Card className="p-5">
              <h2 className="text-base font-semibold text-slate-900">Settings</h2>
              {a.hasAttempts ? (
                <p className="mt-2 text-sm text-slate-600">
                  Students have started practicing, so the opening time and questions per attempt are locked.
                </p>
              ) : (
                <div className="mt-4">
                  <AssignmentSettingsForm
                    assignmentId={a.id}
                    opensAt={a.opensAt}
                    questionsPerAttempt={a.questionsPerAttempt}
                  />
                </div>
              )}
            </Card>
          )}

          {a.live && a.mode === "formative" && (
            <Card className="p-5">
              <h2 className="mb-4 text-base font-semibold text-slate-900">Due date</h2>
              <PracticeDueForm assignmentId={a.id} dueAt={a.dueAt} />
            </Card>
          )}

          {/* Class-wide extensions stop once any grade is finalized (design §4.4). */}
          {a.live && a.mode === "graded" && a.dueAt && !gradebook?.firstFinalizedAt && (
            <Card className="p-5">
              <h2 className="text-base font-semibold text-slate-900">Extend the deadline</h2>
              <p className="mt-1 mb-4 text-sm text-slate-600">
                For the whole class. To extend for one student, use Extend in the Grades table.
              </p>
              <ExtendDeadlineForm assignmentId={a.id} dueAt={a.dueAt} />
            </Card>
          )}

          <Card className="space-y-3 p-5">
            <h2 className="text-base font-semibold text-slate-900">Archive or delete</h2>
            {a.archived ? (
              <ActionButton action={act("unarchive")} label="Unarchive" pendingLabel="Unarchiving…" tone="primary" />
            ) : (
              <>
                <p className="text-sm text-slate-600">
                  Archiving stops practice{a.mode === "graded" ? " (only after every deadline has passed)" : ""}.
                  Students keep their history.
                </p>
                <ActionButton
                  action={act("archive")}
                  label="Archive assignment"
                  pendingLabel="Archiving…"
                  confirmMessage="Archive this assignment? Students won't be able to practice it."
                />
              </>
            )}
            {a.deletable && (
              <>
                <p className="text-sm text-slate-600">
                  Nothing has happened on it yet (no practice or deadline changes), so you can delete it.
                </p>
                <ActionButton
                  action={act("delete")}
                  label="Delete assignment"
                  pendingLabel="Deleting…"
                  confirmMessage="Delete this assignment permanently?"
                  tone="danger"
                />
              </>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
