"use client";

import { OverrideLine, RubricResult } from "@/app/ui/rubric/view";
import { gaveOf, type RubricDetail } from "@/lib/hand-in/feedback";
import { plainNumber as num, rowPoints, rowsSum, rubricTotal } from "@/lib/rubric";

/** Row by row, above the work. Shared with observers. */
export function DetailView({ detail, title, who }: { detail: RubricDetail; title: string; who?: string }) {
  const { rubric, earned } = detail;
  const sum = rowsSum(rowPoints(rubric, earned));
  const gave = gaveOf(detail);
  return (
    <RubricResult
      rubric={rubric}
      earned={earned}
      comments={detail.comments}
      title={title}
      who={who}
      footer={
        gave !== null && detail.total !== null ? (
          <OverrideLine gave={gave} final={detail.total} outOf={detail.outOf} />
        ) : !detail.setsScore && detail.showTotal && rubric.scoring === "points" && sum !== null ? (
          <p className="border-t border-itemline px-4 py-3 text-sm text-slate-700" data-testid="rubric-result-total">
            <span className="font-semibold text-slate-900">
              The rubric’s total: {num(sum)} of {num(rubricTotal(rubric))}.
            </span>{" "}
            It’s for feedback. The score above is the one that counts.
          </p>
        ) : null
      }
    />
  );
}
