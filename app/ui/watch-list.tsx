import Link from "next/link";
import { ActionButton } from "@/app/ui/action-button";
import { Card } from "@/app/ui/card";
import { LocalTime } from "@/app/ui/local-time";
import { getWatchList } from "@/lib/dashboard";
import { dismissWatch } from "@/lib/watch-actions";

/** Dashboard card: students whose activity needs a look (design §4.4). */
export async function WatchList({ teacherId }: { teacherId: string }) {
  const items = await getWatchList(teacherId);
  if (items.length === 0) return null;
  return (
    <Card
      className="mt-8"
      title="Students on watch"
      description="Left a question mid-way, tried to copy, possible browser extensions, consistently very fast answers, or struggling (under half right in their last 20 answers). These are signals to look into, not proof."
    >
      <ul className="divide-y divide-slate-100">
        {items.map((item) => (
          <li key={item.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3" data-testid="watch-item">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-slate-900">{item.studentName}</p>
              <p className="text-sm text-slate-500">
                {item.context}
                {item.latestAt && (
                  <>
                    {" "}
                    · last <LocalTime value={item.latestAt} />
                  </>
                )}
              </p>
              <p className="mt-0.5 text-sm text-amber-800">{item.reasons.join(" · ")}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {item.detailsAssignmentId && (
                <Link
                  href={item.detailsHref ?? `/assignments/${item.detailsAssignmentId}/students/${item.studentId}`}
                  className="rounded-md px-2 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50"
                >
                  Details
                </Link>
              )}
              <ActionButton
                action={dismissWatch.bind(null, item.studentId, item.assignmentId)}
                label="Dismiss"
                pendingLabel="Dismissing…"
              />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
