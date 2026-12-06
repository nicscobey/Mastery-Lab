import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { AssignmentSettingsForm, ExtendDeadlineForm, PracticeDueForm, ReferenceSheetsForm } from "@/app/ui/assignment-forms";
import { Card } from "@/app/ui/card";
import { AddMissingObjectivesButton, AssignmentObjectivesEditor } from "@/app/ui/assignment-objectives-editor";
import { LocalTime } from "@/app/ui/local-time";
import { ModeBadge } from "@/app/ui/review-status";
import { StatusBadge } from "@/app/ui/student-class-list";
import { assignmentAction } from "@/lib/assignment-actions";
import { SHEETS } from "@/lib/reference-sheets/registry";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { requireTeacher } from "@/lib/auth";
import { classReviewPath } from "@/lib/paths";
import { findClassAssignment, getAssignment, getAssignments } from "@/lib/reviews";
import { getAssignmentStudents } from "@/lib/dashboard";
import { getGradebook } from "@/lib/grading";
import { Gradebook } from "@/app/ui/gradebook";
import { StudentProgressTable } from "@/app/ui/student-progress-table";

export const metadata: Metadata = {
  title: "Review in a class",
};

// One review in one class, for its teacher (docs/review-classes-design.md
// §5.2): details, objectives, grades, student progress and class settings.
// Students practice at /assignments/[id]; teachers never see that word.
export default function ClassReviewPage({ params }: PageProps<"/reviews/[reviewId]/classes/[classId]">) {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<div className="h-64 rounded-xl border border-slate-200 bg-white" />}>
        {params.then(({ reviewId, classId }) => (
          <ClassReview reviewId={reviewId} classId={classId} />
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

async function ClassReview({ reviewId, classId }: { reviewId: string; classId: string }) {
  const user = await requireTeacher();
  const assignmentId = await findClassAssignment(user.id, reviewId, classId);
  const a = assignmentId ? await getAssignment(user.id, assignmentId) : null;
  if (!a) notFound();
  const [students, gradebook, siblings] = await Promise.all([
    getAssignmentStudents(a.id, a.classId),
    a.mode === "graded" ? getGradebook(a.id, a.classId) : Promise.resolve(null),
    getAssignments(user.id, { reviewId }),
  ]);
  const act = (op: "archive" | "unarchive" | "delete") => assignmentAction.bind(null, op, a.id, a.classId, a.reviewId);
  const className = a.classSection ? `${a.className} · ${a.classSection}` : a.className;
  const others = siblings.filter((s) => s.id !== a.id).sort((x, y) => x.className.localeCompare(y.className));

  return (
    <>
      <nav aria-label="Breadcrumb" className="text-sm text-slate-600">
        <Link href="/reviews" className="font-medium hover:text-slate-900">
          Reviews
        </Link>{" "}
        ›{" "}
        <Link href={`/reviews/${a.reviewId}`} className="font-medium hover:text-slate-900">
          {a.reviewTitle}
        </Link>{" "}
        › <span className="text-slate-900">{className}</span>
      </nav>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          {a.reviewTitle} · {className}
        </h1>
        <ModeBadge mode={a.mode} />
        {!a.live && <StatusBadge tone="slate">Closed</StatusBadge>}
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          <Link href={`/classes/${a.classId}`} className="font-medium text-brand-700 hover:text-brand-800">
            {className}&rsquo;s page
          </Link>
          {others.length > 0 && (
            <>
              {" "}
              · Other classes:{" "}
              {others.map((o, i) => (
                <span key={o.id}>
                  {i > 0 && " · "}
                  <Link href={classReviewPath(o.reviewId, o.classId)} className="font-medium text-brand-700 hover:text-brand-800">
                    {o.classSection ? `${o.className} · ${o.classSection}` : o.className}
                  </Link>
                </span>
              ))}
            </>
          )}
        </p>
        <Link href={`/reviews/${a.reviewId}/preview?assignment=${a.id}`} className={secondaryButtonClass}>
          Preview as a student
        </Link>
      </div>

      {a.reviewObjectivesNotAssigned.length > 0 && (
        <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="objectives-drift">
          <p>
            <strong>The review now includes objectives {className} doesn&rsquo;t have:</strong>{" "}
            {a.reviewObjectivesNotAssigned.map((o) => (o.code ? `${o.code} · ${o.title}` : o.title)).join(", ")}.
          </p>
          <p className="mt-1">
            A class keeps the objectives it had when the review was added ({a.objectiveCount}) until you add more.
            Students only practice those.
          </p>
          {(() => {
            const ready = a.reviewObjectivesNotAssigned.filter((o) => a.addableObjectives.some((x) => x.id === o.id));
            const allowed = a.live && (a.mode === "formative" || a.deletable);
            if (!allowed) {
              return a.live && a.mode === "graded" ? (
                <p className="mt-1">
                  Students in {className} have started this graded review, so its objectives are locked. Duplicate the
                  review and add the copy instead.
                </p>
              ) : null;
            }
            return ready.length > 0 ? (
              <AddMissingObjectivesButton
                assignmentId={a.id}
                mode={a.mode}
                studentsWithProgress={a.studentsWithProgress}
                currentCount={a.objectiveCount}
                objectiveIds={ready.map((o) => o.id)}
                classLabel={className}
              />
            ) : (
              <p className="mt-1">They need at least 10 active questions before they can be added.</p>
            );
          })()}
        </div>
      )}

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
              <Row label="Question pool">{a.activePoolSize} active questions</Row>
              <Row label="Reference sheets">
                {a.referenceSheets.length
                  ? SHEETS.filter((s) => a.referenceSheets.includes(s.id))
                      .map((s) => s.title)
                      .join(", ")
                  : "None"}
              </Row>
              {a.mode === "graded" && (
                <Row label="Extensions">
                  {a.classExtensionCount} class-wide, {a.individualExtensionCount} individual
                </Row>
              )}
            </dl>
          </Card>

          <Card
            title="Objectives"
            description={
              a.mode === "formative"
                ? "You can add objectives at any time. Removing is only possible before anyone has practiced."
                : "Objectives can change only until a student starts practicing."
            }
          >
            <div className="p-5">
              <AssignmentObjectivesEditor
                classLabel={className}
                assignmentId={a.id}
                reviewId={a.reviewId}
                mode={a.mode}
                live={a.live}
                historyExists={!a.deletable}
                studentsWithProgress={a.studentsWithProgress}
                objectives={a.objectives}
                addable={a.addableObjectives}
              />
            </div>
          </Card>

          {gradebook && (
            <Card title="Grades" description="Finalize after each student's deadline. Extensions and adjustments are recorded with your reason.">
              <Gradebook assignmentId={a.id} data={gradebook} />
            </Card>
          )}

          <Card
            title="Student progress"
            description="Proficiency = objectives the student is proficient in ÷ objectives in this class. Updates as students practice."
          >
            <StudentProgressTable
              rows={students}
              objectiveCount={a.objectiveCount}
              graded={a.mode === "graded"}
              reviewId={a.reviewId}
              classId={a.classId}
            />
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
              <h2 className="text-base font-semibold text-slate-900">Class settings</h2>
              {a.hasAttempts ? (
                <p className="mt-2 text-sm text-slate-600">
                  Students have started practicing, so the opening time is locked.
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

          {a.live && (
            <Card className="p-5">
              <h2 className="mb-4 text-base font-semibold text-slate-900">Reference sheets</h2>
              <ReferenceSheetsForm assignmentId={a.id} allowed={a.referenceSheets} />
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
            <h2 className="text-base font-semibold text-slate-900">Close or remove</h2>
            {a.archived ? (
              <ActionButton action={act("unarchive")} label="Reopen" pendingLabel="Reopening…" tone="primary" />
            ) : (
              <>
                <p className="text-sm text-slate-600">
                  Closing stops practice in {className}
                  {a.mode === "graded" ? " (only after every deadline has passed)" : ""}. Students keep their history.
                </p>
                <ActionButton
                  action={act("archive")}
                  label={`Close for ${className}`}
                  pendingLabel="Closing…"
                  confirmMessage={`Close this review for ${className}? Students won't be able to practice it.`}
                />
              </>
            )}
            {a.deletable && (
              <>
                <p className="text-sm text-slate-600">
                  Nothing has happened in {className} yet (no practice or deadline changes), so you can remove the
                  review from it.
                </p>
                <ActionButton
                  action={act("delete")}
                  label={`Remove from ${className}`}
                  pendingLabel="Removing…"
                  confirmMessage={`Remove this review from ${className}? Its class settings are deleted.`}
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
