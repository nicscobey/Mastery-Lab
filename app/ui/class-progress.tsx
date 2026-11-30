import { Card } from "@/app/ui/card";
import { ProgressBar } from "@/app/ui/progress-bar";
import type { ClassSummary } from "@/lib/sample-data";

/** How far below target a class can fall before it's flagged. */
const ATTENTION_MARGIN = 10;

export function ClassProgress({
  classes,
  target,
}: {
  classes: ClassSummary[];
  target: number;
}) {
  return (
    <Card
      title="Class progress"
      description={`Average mastery against the ${target}% target.`}
    >
      <ul className="divide-y divide-slate-100">
        {classes.map((c) => {
          const needsAttention = c.averageMastery < target - ATTENTION_MARGIN;

          return (
            <li key={c.id} className="px-5 py-4">
              <div className="flex items-baseline justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900">
                    {c.name}{" "}
                    <span className="font-normal text-slate-500">
                      · {c.period}
                    </span>
                  </p>
                </div>
                <p className="shrink-0 text-sm font-semibold text-slate-900 tabular-nums">
                  {c.averageMastery}%
                </p>
              </div>

              <div className="mt-2.5">
                <ProgressBar
                  value={c.averageMastery}
                  target={target}
                  label={`${c.name} ${c.period}: ${c.averageMastery}% average mastery`}
                />
              </div>

              <div className="mt-2 flex items-center justify-between gap-3 text-xs text-slate-500">
                <span>
                  {c.studentsAtTarget} of {c.studentCount} students at target
                </span>
                {needsAttention && (
                  <span className="font-medium text-amber-700">
                    Needs attention
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="flex items-center gap-2 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
        <span aria-hidden="true" className="inline-block h-3 w-0.5 rounded-full bg-slate-700" />
        Mastery target
      </p>
    </Card>
  );
}
