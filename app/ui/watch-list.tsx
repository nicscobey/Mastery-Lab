import Link from "next/link";
import { ActionButton } from "@/app/ui/action-button";
import { Card } from "@/app/ui/card";
import { LocalTime } from "@/app/ui/local-time";
import { attentionSummary, getAttentionFlags, summaryText } from "@/lib/attention";
import { getWatchList } from "@/lib/dashboard";
import { classStudentsPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";
import { dismissWatch } from "@/lib/watch-actions";

/**
 * Dashboard card: students whose activity needs a look (design §4.4), and one
 * line per class for missing work and inactive students (phase 5 decision 12),
 * so a whole period missing one practice doesn't push the rest off Home.
 */
export async function WatchList({ teacherId }: { teacherId: string }) {
  const [items, flags] = await Promise.all([getWatchList(teacherId), getAttentionFlags(teacherId)]);
  const summary = attentionSummary(flags);
  if (items.length === 0 && summary.length === 0) return null;
  const names = await classNames(summary.map((s) => s.courseId));
  return (
    <Card
      className="mt-8"
      title="Students on watch"
      description="Missing work and students with no work in 7 days, by class. Then: left a question mid-way, tried to copy, possible browser extensions, consistently very fast answers, or struggling (under half right in their last 20 answers). These are signals to look into, not proof."
    >
      {summary.length > 0 && (
        <ul className="divide-y divide-slate-100 border-b border-slate-100">
          {summary
            .map((s) => ({ ...s, name: names.get(s.courseId) ?? "Class" }))
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((s) => (
              <li key={s.courseId} data-testid="attention-summary">
                <Link
                  href={classStudentsPath(s.courseId)}
                  className="flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-slate-50"
                >
                  <span>
                    <span className="font-medium text-slate-900">{s.name}:</span>{" "}
                    <span className="text-amber-800">{summaryText(s)}</span>
                  </span>
                  <span className="shrink-0 font-medium text-brand-700">Students →</span>
                </Link>
              </li>
            ))}
        </ul>
      )}
      <ul className="divide-y divide-slate-100">
        {items.map((item) => (
          <li key={item.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3" data-testid="watch-item">
            <div className="min-w-0 flex-1 basis-60">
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
                label="Mark as helped"
                pendingLabel="Saving…"
              />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

async function classNames(ids: string[]) {
  if (ids.length === 0) return new Map<string, string>();
  const supabase = await createClient();
  const { data, error } = await supabase.from("courses").select("id, name").in("id", ids);
  if (error) throw new Error("Could not load your classes.");
  return new Map((data ?? []).map((c) => [c.id as string, c.name as string]));
}
