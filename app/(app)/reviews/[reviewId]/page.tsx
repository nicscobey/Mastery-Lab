import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { AssignForm } from "@/app/ui/assignment-forms";
import { Card } from "@/app/ui/card";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { AssignmentList } from "@/app/ui/assignment-list";
import { ObjectivePicker } from "@/app/ui/objective-picker";
import { ReviewStatusBadge } from "@/app/ui/review-status";
import { requireTeacher } from "@/lib/auth";
import { reviewAction } from "@/lib/review-actions";
import { getReview, type ReviewDetail } from "@/lib/reviews";

export const metadata: Metadata = {
  title: "Review",
};

export default function ReviewPage({ params }: PageProps<"/reviews/[reviewId]">) {
  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Link href="/reviews" className="text-sm font-medium text-slate-600 hover:text-slate-900">
        &larr; Reviews
      </Link>
      <Suspense fallback={<div className="mt-4 h-64 rounded-xl border border-slate-200 bg-white" />}>
        {params.then(({ reviewId }) => (
          <Review reviewId={reviewId} />
        ))}
      </Suspense>
    </main>
  );
}

async function Review({ reviewId }: { reviewId: string }) {
  const user = await requireTeacher();
  const review = await getReview(user.id, reviewId);
  if (!review) notFound();
  const act = (op: Parameters<typeof reviewAction>[0]) => reviewAction.bind(null, op, review.id);

  return (
    <>
      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{review.title}</h1>
            <ReviewStatusBadge status={review.status} archived={review.archived} />
          </div>
          {review.description && (
            <p className="mt-2 max-w-2xl whitespace-pre-wrap text-slate-600">{review.description}</p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {review.objectives.length > 0 && (
            <Link href={`/reviews/${review.id}/preview`} className={secondaryButtonClass} data-testid="preview-review">
              Try it
            </Link>
          )}
          {!review.archived && (
            <Link href={`/reviews/${review.id}/edit`} className={secondaryButtonClass}>
              Edit
            </Link>
          )}
          <ActionButton action={act("duplicate")} label="Duplicate" pendingLabel="Duplicating…" />
        </div>
      </div>

      {review.archived && (
        <div className="mt-6 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-sm text-slate-700">
          <span>This review is archived. Existing assignments aren&rsquo;t affected.</span>
          <ActionButton action={act("unarchive")} label="Unarchive" pendingLabel="Unarchiving…" tone="primary" />
        </div>
      )}

      <div className="mt-8 space-y-6">
        <Card
          title="Objectives"
          description={
            review.status === "published"
              ? "Students practice these in order. A published review must keep every objective ready (10 active questions)."
              : "Students practice these in order. Each needs at least 10 active questions before you can publish."
          }
        >
          <div className="p-5">
            <ObjectivePicker
              reviewId={review.id}
              selected={review.objectives}
              available={review.available}
              editable={!review.archived}
            />
          </div>
        </Card>

        {review.assignments.length > 0 && (
          <div className="rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900" data-testid="assigned-note">
            <p>
              <strong>Changes to the objectives apply to new assignments.</strong> Classes this review is already
              assigned to keep the objectives they were assigned with.
            </p>
            {Object.keys(review.missingFromAssignment).length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {review.assignments
                  .filter((a) => review.missingFromAssignment[a.id])
                  .map((a) => (
                    <li key={a.id}>
                      <Link href={`/assignments/${a.id}`} className="font-medium underline">
                        {a.classSection ? `${a.className} · ${a.classSection}` : a.className}
                      </Link>{" "}
                      doesn&rsquo;t have: {review.missingFromAssignment[a.id].map((o) => o.title).join(", ")}
                    </li>
                  ))}
              </ul>
            )}
          </div>
        )}

        {!review.archived && <Publishing review={review} act={act} />}

        <Card title="Assignments" description="Classes this review is assigned to.">
          <AssignmentList assignments={review.assignments} />
          {!review.archived && review.status === "published" && (
            <div className="border-t border-slate-100 p-5">
              <h3 className="text-sm font-semibold text-slate-900">Assign to a class</h3>
              {review.assignableClasses.length > 0 ? (
                <div className="mt-4">
                  <AssignForm reviewId={review.id} classes={review.assignableClasses} />
                </div>
              ) : (
                <p className="mt-2 text-sm text-slate-500">
                  {review.assignments.length > 0
                    ? "It's assigned to all your classes. To assign it again (for example as a retake), duplicate the review."
                    : "You don't have any active classes yet."}{" "}
                  <Link href="/classes/new" className="font-medium text-brand-700 hover:text-brand-800">
                    Create a class
                  </Link>
                </p>
              )}
            </div>
          )}
        </Card>

        {!review.archived && (
          <div className="border-t border-slate-200 pt-6">
            <ActionButton
              action={act("archive")}
              label="Archive review"
              pendingLabel="Archiving…"
              confirmMessage="Archive this review? It can't be assigned while archived. Existing assignments keep working."
              tone="danger"
            />
          </div>
        )}
      </div>
    </>
  );
}

function Publishing({
  review,
  act,
}: {
  review: ReviewDetail;
  act: (op: "publish" | "unpublish") => () => Promise<{ error?: string } | undefined>;
}) {
  if (review.status === "published") {
    return (
      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex-1 text-sm text-slate-600">
            Published: you can assign it to classes. Unpublishing stops new assignments; existing ones keep working.
          </p>
          <ActionButton action={act("unpublish")} label="Unpublish" pendingLabel="Unpublishing…" />
        </div>
      </Card>
    );
  }
  const notReady = review.objectives.filter((o) => !o.ready);
  const canPublish = review.objectives.length > 0 && notReady.length === 0;
  return (
    <Card className="p-5">
      <h2 className="text-base font-semibold text-slate-900">Publish</h2>
      <p className="mt-1 text-sm text-slate-600">
        {canPublish
          ? "Ready to publish. Once published, you can assign it to your classes."
          : review.objectives.length === 0
            ? "Add at least one objective, then publish."
            : `${notReady.length} ${notReady.length === 1 ? "objective needs" : "objectives need"} at least 10 active questions first.`}
      </p>
      {notReady.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-sm text-amber-800">
          {notReady.map((o) => (
            <li key={o.id}>
              <Link href={`/question-bank/${o.id}`} className="underline hover:text-amber-900">
                {o.title}
              </Link>{" "}
              has {o.activeQuestions} active
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4">
        <ActionButton action={act("publish")} label="Publish review" pendingLabel="Publishing…" tone="primary" />
      </div>
    </Card>
  );
}
