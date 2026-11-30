import { Card } from "@/app/ui/card";
import { ProgressBar } from "@/app/ui/progress-bar";
import type { ReviewStatus, ReviewSummary } from "@/lib/sample-data";

const statusStyles: Record<ReviewStatus, string> = {
  Active: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  Draft: "bg-slate-50 text-slate-600 ring-slate-500/20",
  Closed: "bg-amber-50 text-amber-700 ring-amber-600/20",
};

function StatusBadge({ status }: { status: ReviewStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${statusStyles[status]}`}
    >
      {status}
    </span>
  );
}

export function RecentReviews({ reviews }: { reviews: ReviewSummary[] }) {
  return (
    <Card
      title="Recent reviews"
      description="Reviews you've created or assigned recently."
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs font-medium tracking-wide text-slate-500 uppercase">
            <tr className="border-b border-slate-100">
              <th scope="col" className="px-5 py-2.5 font-medium">
                Review
              </th>
              <th scope="col" className="hidden px-5 py-2.5 font-medium md:table-cell">
                Content
              </th>
              <th scope="col" className="hidden px-5 py-2.5 font-medium sm:table-cell">
                Due
              </th>
              <th scope="col" className="px-5 py-2.5 font-medium">
                At target
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {reviews.map((review) => (
              <tr key={review.id} className="hover:bg-slate-50/60">
                <td className="px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-900">
                      {review.title}
                    </span>
                    <StatusBadge status={review.status} />
                  </div>
                  <p className="mt-0.5 text-slate-500">
                    {review.className ?? "Not yet assigned"}
                  </p>
                </td>
                <td className="hidden px-5 py-3.5 whitespace-nowrap text-slate-600 md:table-cell">
                  {review.objectiveCount} objectives · {review.questionCount}{" "}
                  questions
                </td>
                <td className="hidden px-5 py-3.5 whitespace-nowrap text-slate-600 sm:table-cell">
                  {review.dueLabel ?? "—"}
                </td>
                <td className="w-36 px-5 py-3.5">
                  {review.status === "Draft" ? (
                    <span className="text-slate-400">—</span>
                  ) : (
                    <div className="flex items-center gap-3">
                      <ProgressBar
                        value={review.percentAtTarget}
                        label={`${review.title}: ${review.percentAtTarget}% of students at target`}
                      />
                      <span className="w-9 text-right text-slate-700 tabular-nums">
                        {review.percentAtTarget}%
                      </span>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
