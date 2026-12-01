import Link from "next/link";
import { ChevronRightIcon } from "@/app/ui/icons";
import { LocalTime } from "@/app/ui/local-time";
import { ModeBadge } from "@/app/ui/review-status";
import { StatusBadge } from "@/app/ui/student-class-list";
import type { AssignmentSummary } from "@/lib/reviews";

/** Assignments, labelled by class (on a review page) or by review (on a class page). */
export function AssignmentList({
  assignments,
  show = "class",
}: {
  assignments: AssignmentSummary[];
  show?: "class" | "review";
}) {
  if (assignments.length === 0) {
    return <p className="px-5 py-5 text-sm text-slate-500">Not assigned yet.</p>;
  }
  return (
    <ul className="divide-y divide-slate-100">
      {assignments.map((a) => (
        <li key={a.id}>
          <Link href={`/assignments/${a.id}`} className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-slate-50">
            <div className="min-w-0">
              <p className="truncate font-medium text-slate-900">
                {show === "class" ? (a.classSection ? `${a.className} · ${a.classSection}` : a.className) : a.reviewTitle}
              </p>
              <p className="mt-0.5 text-sm text-slate-500">
                Opens <LocalTime value={a.opensAt} />
                {a.dueAt && (
                  <>
                    {" "}
                    · due <LocalTime value={a.dueAt} />
                  </>
                )}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <ModeBadge mode={a.mode} />
              {!a.live && <StatusBadge tone="slate">Archived</StatusBadge>}
              <ChevronRightIcon className="size-4 text-slate-400" />
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
