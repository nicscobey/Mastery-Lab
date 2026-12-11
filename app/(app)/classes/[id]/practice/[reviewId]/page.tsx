import type { Metadata } from "next";
import { getCourseDefaults } from "@/lib/gradebook-data";
import { isSheetId } from "@/lib/reference-sheets/registry";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { AssignForm } from "@/app/ui/assignment-forms";
import { Card } from "@/app/ui/card";
import { ClassSkeleton } from "@/app/ui/class-header";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { ObjectivePicker } from "@/app/ui/objective-picker";
import { PracticeUnitMenu } from "@/app/ui/practice-unit";
import { PublishCard } from "@/app/ui/publish-practice";
import { ReviewClasses } from "@/app/ui/review-classes";
import { ReviewStatusBadge } from "@/app/ui/review-status";
import { requireTeacher } from "@/lib/auth";
import { getClassContent } from "@/lib/class-content";
import { classPath, classUnitsPath, practiceEditPath, practicePath, practicePreviewPath, skillPath } from "@/lib/paths";
import { reviewAction } from "@/lib/review-actions";
import { getReviewClasses, sortClassRows, toPlanClass, toSyncClass } from "@/lib/review-classes";
import { getReview, type ReviewDetail } from "@/lib/reviews";

export const metadata: Metadata = {
  title: "Practice",
};

// A practice in its class (docs/redesign-phase-3-plan.md §1): its skills in
// order, then one row per period it's assigned to.
export default function PracticePage({ params }: PageProps<"/classes/[id]/practice/[reviewId]">) {
  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<ClassSkeleton />}>
        {params.then(({ id, reviewId }) => (
          <Practice courseId={id} reviewId={reviewId} />
        ))}
      </Suspense>
    </main>
  );
}

async function Practice({ courseId, reviewId }: { courseId: string; reviewId: string }) {
  const user = await requireTeacher();
  const review = await getReview(user.id, reviewId);
  if (!review || !review.courseId) notFound();
  // A link with the wrong class (copied by hand, say) goes to the right one.
  if (review.courseId !== courseId) redirect(practicePath(review.courseId, review.id));
  const [content, rows, defaults] = await Promise.all([
    getClassContent(user.id, courseId),
    getReviewClasses(review.assignments, review).then(sortClassRows),
    getCourseDefaults(courseId),
  ]);
  if (!content) notFound();
  const unit = content.units.find((u) => u.id === review.unitId) ?? null;
  const act = (op: Parameters<typeof reviewAction>[0]) => reviewAction.bind(null, op, review.id);

  return (
    <>
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
        <Link href={classPath(courseId)} className="font-medium hover:text-slate-900">
          {content.course.name}
        </Link>
        <span aria-hidden>/</span>
        <Link href={classUnitsPath(courseId)} className="font-medium hover:text-slate-900">
          {unit?.title ?? "No unit"}
        </Link>
        {review.activityId && !review.archived && (
          <PracticeUnitMenu
            courseId={courseId}
            activityId={review.activityId}
            unitId={review.unitId}
            units={content.units.map((u) => ({ id: u.id, title: u.title }))}
          />
        )}
        <span aria-hidden>/</span>
        <span className="text-slate-900">{review.title}</span>
      </nav>

      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-md bg-accent-50 px-2 py-0.5 text-xs font-semibold text-accent-700">Practice</span>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{review.title}</h1>
            <ReviewStatusBadge status={review.status} archived={review.archived} />
          </div>
          {review.description && (
            <p className="mt-2 max-w-2xl whitespace-pre-wrap text-slate-600">{review.description}</p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {review.objectives.length > 0 && (
            <Link href={practicePreviewPath(courseId, review.id)} className={secondaryButtonClass} data-testid="preview-review">
              Try it
            </Link>
          )}
          {!review.archived && (
            <Link href={practiceEditPath(courseId, review.id)} className={secondaryButtonClass}>
              Edit
            </Link>
          )}
          <ActionButton action={act("duplicate")} label="Duplicate" pendingLabel="Duplicating…" />
        </div>
      </div>

      {review.archived && (
        <div className="mt-6 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-sm text-slate-700">
          <span>This practice is archived. Periods that already have it aren&rsquo;t affected.</span>
          <ActionButton action={act("unarchive")} label="Unarchive" pendingLabel="Unarchiving…" tone="primary" />
        </div>
      )}

      <div className="mt-8 space-y-6">
        <Card
          title="Skills"
          description={
            review.status === "published"
              ? "Students practice these in order. A published practice must keep every skill ready (10 active questions)."
              : "Students practice these in order. Each needs at least 10 active questions before you can publish."
          }
        >
          <div className="p-5">
            <ObjectivePicker
              courseId={courseId}
              reviewId={review.id}
              selected={review.objectives}
              available={review.available}
              editable={!review.archived}
              classes={rows.map(toSyncClass)}
            />
          </div>
        </Card>

        {!review.archived && <Publishing
            courseId={courseId}
            review={review}
            act={act}
            periods={content.periods
              .filter((p) => !p.archived && review.assignableClasses.some((c) => c.id === p.id))
              .map((p) => ({ id: p.id, label: p.label }))}
          />}

        <Card
          title="Periods"
          description="Each period has its own dates, reference sheets and skills. Edit one period, or apply a change to all."
        >
          <ReviewClasses courseId={courseId} reviewId={review.id} rows={rows} plan={rows.map(toPlanClass)} />
          {!review.archived && review.status === "published" && (
            <div className="border-t border-slate-100 p-5">
              <h3 className="text-sm font-semibold text-slate-900">Assign to more periods</h3>
              {review.assignableClasses.length > 0 ? (
                <div className="mt-4">
                  <AssignForm reviewId={review.id} classes={review.assignableClasses} defaultSheets={defaults?.practice.reference_sheet_ids.filter(isSheetId)} />
                </div>
              ) : (
                <p className="mt-2 text-sm text-slate-500">
                  {review.assignments.length > 0
                    ? "Every period in this class has it. To give a period a retake, duplicate the practice and assign the copy."
                    : "This class has no open periods yet."}
                </p>
              )}
            </div>
          )}
        </Card>

        {!review.archived && (
          <div className="border-t border-slate-200 pt-6">
            <ActionButton
              action={act("archive")}
              label="Archive practice"
              pendingLabel="Archiving…"
              confirmMessage="Archive this practice? It can't be assigned to periods while archived. Periods that already have it keep working."
              tone="danger"
            />
          </div>
        )}
      </div>
    </>
  );
}

function Publishing({
  courseId,
  review,
  act,
  periods,
}: {
  courseId: string;
  review: ReviewDetail;
  act: (op: "publish" | "unpublish") => () => Promise<{ error?: string } | undefined>;
  periods: { id: string; label: string }[];
}) {
  const notReady = review.objectives.filter((o) => !o.ready);
  const canPublish = review.objectives.length > 0 && notReady.length === 0;
  const published = review.status === "published";
  // One PublishCard in both states, so its message survives publishing.
  return (
    <Card className="p-5">
      <PublishCard reviewId={review.id} published={published} canPublish={canPublish} periods={periods} unpublish={act("unpublish")}>
        {!published && (
          <>
            <h2 className="text-base font-semibold text-slate-900">Publish</h2>
            <p className="mt-1 text-sm text-slate-600">
              {canPublish
                ? "Ready to publish. Assign it now, or publish and assign it to periods later."
                : review.objectives.length === 0
                  ? "Add at least one skill, then publish."
                  : `${notReady.length} ${notReady.length === 1 ? "skill needs" : "skills need"} at least 10 active questions first.`}
            </p>
            {notReady.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-sm text-amber-800">
                {notReady.map((o) => (
                  <li key={o.id}>
                    <Link href={skillPath(courseId, o.id)} className="underline hover:text-amber-900">
                      {o.title}
                    </Link>{" "}
                    has {o.activeQuestions} active
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </PublishCard>
    </Card>
  );
}
