import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { ChevronRightIcon, PlusIcon } from "@/app/ui/icons";
import { ReviewStatusBadge } from "@/app/ui/review-status";
import { requireTeacher } from "@/lib/auth";
import { getReviews } from "@/lib/reviews";

export const metadata: Metadata = {
  title: "Reviews",
};

export default function ReviewsPage() {
  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Reviews</h1>
          <p className="mt-2 max-w-xl text-slate-600">
            A review bundles learning objectives for students to become proficient in. Publish it, then add it to
            your classes.
          </p>
        </div>
        <Link href="/reviews/new" className={`${primaryButtonClass} self-start sm:self-auto`}>
          <PlusIcon className="size-4" />
          New review
        </Link>
      </div>
      <Suspense fallback={<div className="mt-8 h-48 rounded-xl border border-slate-200 bg-white" />}>
        <ReviewList />
      </Suspense>
    </main>
  );
}

async function ReviewList() {
  const user = await requireTeacher();
  const reviews = await getReviews(user.id);
  return (
    <Card className="mt-8">
      {reviews.length === 0 ? (
        <p className="px-5 py-6 text-sm text-slate-500">
          No reviews yet. Create one and add objectives from your Question Bank.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {reviews.map((r) => (
            <li key={r.id}>
              <Link href={`/reviews/${r.id}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-slate-50">
                <div className="min-w-0">
                  <p className={`truncate font-medium ${r.archived ? "text-slate-500" : "text-slate-900"}`}>{r.title}</p>
                  <p className="mt-0.5 text-sm text-slate-500">
                    {r.objectiveCount} {r.objectiveCount === 1 ? "objective" : "objectives"} · in{" "}
                    {r.assignmentCount} {r.assignmentCount === 1 ? "class" : "classes"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <ReviewStatusBadge status={r.status} archived={r.archived} />
                  <ChevronRightIcon className="size-4 text-slate-400" />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
