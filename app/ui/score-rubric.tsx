"use client";

import { useEffect, useState } from "react";
import { DetailView } from "@/app/ui/hand-in/rubric-detail";
import type { GradeWords } from "@/app/ui/my-grades";
import type { RubricDetail } from "@/lib/hand-in/feedback";
import { getRubricOnScore } from "@/lib/rubric-result-actions";

/** Row by row, in an opened hand-in score on Grades. Read when it's opened, never with the page. Observers see the same. */
export function ScoreRubric({ courseId, assignmentId, studentId, w }: { courseId: string; assignmentId: string; studentId: string | null; w: GradeWords }) {
  const [got, setGot] = useState<{ detail?: RubricDetail | null; error?: string } | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let on = true;
    getRubricOnScore(courseId, assignmentId, studentId)
      .catch(() => ({ error: "Couldn’t load how each row went. Check your connection and try again." }))
      .then((r) => on && setGot(r));
    return () => {
      on = false;
    };
  }, [courseId, assignmentId, studentId, tries]);
  if (got?.error)
    return (
      <p role="alert">
        {got.error}{" "}
        <button
          type="button"
          className="min-h-8 font-semibold text-brand-700 underline underline-offset-2"
          onClick={() => {
            setGot(null);
            setTries(tries + 1);
          }}
        >
          Try again
        </button>
      </p>
    );
  if (!got?.detail) return null;
  const name = w.observed ?? undefined;
  return <DetailView detail={got.detail} title={`How ${name ?? "you"} did on each row`} who={name} />;
}
