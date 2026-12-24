import { EditorsOnly } from "@/app/ui/class-role";
import { OnlyTestStudent } from "@/app/ui/only-test-student";
import { SeeAsStudent } from "@/app/ui/see-as-student";
import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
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
import { requireClassTeacher } from "@/lib/class-access";
import { getClassContent } from "@/lib/class-content";
import {
  classPath,
  classUnitsPath,
  classStudentsPath,
  practicePath,
  practicePeriodPath,
  practicePreviewPath,
} from "@/lib/paths";
import { findClassAssignment, getAssignment, getAssignments, practiceClassOf } from "@/lib/reviews";
import { getAssignmentStudents } from "@/lib/dashboard";
import { getGradebook } from "@/lib/grading";
import { Gradebook } from "@/app/ui/gradebook";
import { NotGivenNote } from "@/app/ui/not-given-note";
import { StudentProgressTable } from "@/app/ui/student-progress-table";

export const metadata: Metadata = {
  title: "Practice in a period",
};

// One practice in one period, for its teacher (docs/review-classes-design.md
// §5.2): details, skills, grades, student progress and the period's settings.
// Students practice at /assignments/[id]; teachers never see that word.
export default function PracticePeriodPage({ params }: PageProps<"/classes/[id]/practice/[reviewId]/periods/[periodId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {params.then(({ id, reviewId, periodId }) => (
          <ClassReview courseId={id} reviewId={reviewId} classId={periodId} />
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

async function ClassReview({ courseId, reviewId, classId }: { courseId: string; reviewId: string; classId: string }) {
  const { teacherId } = await requireClassTeacher(courseId, "see");
  const [home, assignmentId] = await Promise.all([
    practiceClassOf(reviewId),
    findClassAssignment(teacherId, reviewId, classId),
  ]);
  const a = assignmentId ? await getAssignment(teacherId, assignmentId) : null;
  if (!a || !home) notFound();
  if (home !== courseId) redirect(practicePeriodPath(home, reviewId, classId));
  const [content, students, gradebook, siblings] = await Promise.all([
    getClassContent(teacherId, courseId),
    getAssignmentStudents(a.id, a.classId),
    a.mode === "graded" ? getGradebook(a.id, a.classId) : Promise.resolve(null),
    getAssignments(teacherId, { reviewId }),
  ]);
  const act = (op: "archive" | "unarchive" | "delete") => assignmentAction.bind(null, op, a.id, a.classId, a.reviewId);
  const className = a.classSection ? `${a.className} · ${a.classSection}` : a.className;
  const others = siblings.filter((s) => s.id !== a.id).sort((x, y) => x.className.localeCompare(y.className));
  if (!content) notFound();
  const unitId = content.activities.find((x) => x.reviewId === reviewId)?.unitId ?? null;
  const unit = content.units.find((u) => u.id === unitId);
  const period = a.classSection ?? a.className;

  return (
    <>
      <PageTop>
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
          <Link href={classPath(courseId)} className="font-medium hover:text-slate-900">
            {content.course.name}
          </Link>
          <span aria-hidden>/</span>
          <Link href={classUnitsPath(courseId)} className="font-medium hover:text-slate-900">
            {unit?.title ?? "No unit"}
          </Link>
          <span aria-hidden>/</span>
          <Link href={practicePath(courseId, reviewId)} className="font-medium hover:text-slate-900">
            {a.reviewTitle}
          </Link>
          <span aria-hidden>/</span>
          <span className="text-slate-900">{period}</span>
        </nav>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="page-title">
            {a.reviewTitle} · {className}
          </h1>
          <ModeBadge mode={a.mode} />
          {!a.live && <StatusBadge tone="slate">Closed</StatusBadge>}
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-600">
            <Link href={classStudentsPath(courseId, a.classId)} className="font-medium text-brand-700 hover:text-brand-800">
              {period}&rsquo;s students
            </Link>
            {others.length > 0 && (
              <>
                {" "}
                · Other periods:{" "}
                {others.map((o, i) => (
                  <span key={o.id}>
                    {i > 0 && " · "}
                    <Link href={practicePeriodPath(courseId, o.reviewId, o.classId)} className="font-medium text-brand-700 hover:text-brand-800">
                      {o.classSection ?? o.className}
                    </Link>
                  </span>
                ))}
              </>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Link href={practicePreviewPath(courseId, a.reviewId, a.id)} className={secondaryButtonClass}>
              Preview as a student
            </Link>
            <SeeAsStudent />
          </div>
        </div>
      </PageTop>
      {a.hasAttempts && a.live && <OnlyTestStudent kind="practice" itemId={reviewId} periods={content.periods} />}

      <EditorsOnly>
      {a.reviewObjectivesNotAssigned.length > 0 && (
        <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="objectives-drift">
          <p>
            <strong>The practice now includes skills {period} doesn&rsquo;t have:</strong>{" "}
            {a.reviewObjectivesNotAssigned.map((o) => (o.code ? `${o.code} · ${o.title}` : o.title)).join(", ")}.
          </p>
          <p className="mt-1">
            A period keeps the skills it had when the practice was assigned ({a.objectiveCount}) until you add more.
            Students only practice those.
          </p>
          {(() => {
            const ready = a.reviewObjectivesNotAssigned.filter((o) => a.addableObjectives.some((x) => x.id === o.id));
            const allowed = a.live && (a.mode === "formative" || a.deletable);
            if (!allowed) {
              return a.live && a.mode === "graded" ? (
                <p className="mt-1">
                  Students in {period} have started this graded practice, so its skills are locked. Duplicate the
                  practice and assign the copy instead.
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
                classLabel={period}
              />
            ) : (
              <p className="mt-1">They need at least 10 active questions before they can be added.</p>
            );
          })()}
        </div>
      )}
      </EditorsOnly>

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

          <EditorsOnly>
          <Card
            title="Skills"
            description={
              a.mode === "formative"
                ? "You can add skills at any time. Removing is only possible before anyone has practiced."
                : "Skills can change only until a student starts practicing."
            }
          >
            <div className="p-5">
              <AssignmentObjectivesEditor
                classLabel={period}
                assignmentId={a.id}
                practiceHref={practicePath(courseId, a.reviewId)}
                mode={a.mode}
                live={a.live}
                historyExists={!a.deletable}
                studentsWithProgress={a.studentsWithProgress}
                objectives={a.objectives}
                addable={a.addableObjectives}
              />
            </div>
          </Card>
          </EditorsOnly>

          {gradebook && (
            <Card title="Grades" description="Finalize after each student's deadline. Extensions and adjustments are recorded with your reason.">
              <Gradebook
                assignmentId={a.id}
                courseId={courseId}
                activityId={content.activities.find((x) => x.reviewId === reviewId)?.activityId ?? null}
                title={a.reviewTitle}
                data={gradebook}
              />
            </Card>
          )}

          <Card
            title="Student progress"
            description="Proficiency = skills the student is proficient in ÷ skills in this period. Updates as students practice."
          >
            <StudentProgressTable
              rows={students}
              objectiveCount={a.objectiveCount}
              graded={a.mode === "graded"}
              courseId={courseId}
              reviewId={a.reviewId}
              classId={a.classId}
            />
            <NotGivenNote assignmentId={a.id} />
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

        <EditorsOnly>
        <div className="space-y-6">
          {a.live && (
            <Card className="p-5">
              <h2 className="panel-title">Period settings</h2>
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
              <h2 className="panel-title">Reference sheets</h2>
              <ReferenceSheetsForm assignmentId={a.id} allowed={a.referenceSheets} />
            </Card>
          )}

          {a.live && a.mode === "formative" && (
            <Card className="p-5">
              <h2 className="panel-title">Due date</h2>
              <PracticeDueForm assignmentId={a.id} dueAt={a.dueAt} />
            </Card>
          )}

          {/* Class-wide extensions stop once any grade is finalized (design §4.4). */}
          {a.live && a.mode === "graded" && a.dueAt && !gradebook?.firstFinalizedAt && (
            <Card className="p-5">
              <h2 className="panel-title">Extend the deadline</h2>
              <p className="mt-1 mb-4 text-sm text-slate-600">
                For the whole period. To extend for one student, use Extend in the Grades table.
              </p>
              <ExtendDeadlineForm assignmentId={a.id} dueAt={a.dueAt} />
            </Card>
          )}

          <Card className="space-y-3 p-5">
            <h2 className="panel-title">Close or remove</h2>
            {a.archived ? (
              <ActionButton action={act("unarchive")} label="Reopen" pendingLabel="Reopening…" tone="primary" />
            ) : (
              <>
                <p className="text-sm text-slate-600">
                  Closing stops practice in {period}
                  {a.mode === "graded" ? " (only after every deadline has passed)" : ""}. Students keep their history.
                </p>
                <ActionButton
                  action={act("archive")}
                  label={`Close for ${period}`}
                  pendingLabel="Closing…"
                  confirmMessage={`Close this practice for ${period}? Students won't be able to practice it.`}
                />
              </>
            )}
            {a.deletable && (
              <>
                <p className="text-sm text-slate-600">
                  Nothing has happened in {period} yet (no practice or deadline changes), so you can remove the
                  practice from it.
                </p>
                <ActionButton
                  action={act("delete")}
                  label={`Remove from ${period}`}
                  pendingLabel="Removing…"
                  confirmMessage={`Remove this practice from ${period}? Its period settings are deleted.`}
                  tone="danger"
                />
              </>
            )}
          </Card>
        </div>
        </EditorsOnly>
      </div>
    </>
  );
}
