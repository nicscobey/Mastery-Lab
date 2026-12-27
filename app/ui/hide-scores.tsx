"use client";

import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { PopUp } from "@/app/ui/pop-up";
import { useToast } from "@/app/ui/toast";
import { setScoresHidden } from "@/lib/score-change-actions";

/** "Hide scores from students…" on an assessment's or hand-in's menu in Grades: one period at a time, and it says what students lose. */
export function HideScores({
  courseId,
  activityId,
  title,
  periods,
  onClose,
}: {
  courseId: string;
  activityId: string;
  title: string;
  /** Periods whose students can see scores now, and how many can. */
  periods: { id: string; label: string; count: number }[];
  onClose: () => void;
}) {
  const toast = useToast();
  const [chosen, setChosen] = useState(periods[0]);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const hide = () =>
    start(async () => {
      setError(null);
      const r = await setScoresHidden(courseId, activityId, chosen.id, true).catch(() => ({ error: "Couldn't save. Check your connection and try again." }));
      if (r.error) return setError(r.error);
      toast({ message: `Hid ${chosen.label}’s scores on ${title}.`, undo: () => setScoresHidden(courseId, activityId, chosen.id, false) });
      onClose();
    });
  return (
    <PopUp
      title="Hide scores from students"
      onClose={onClose}
      size="question"
      testId="hide-scores"
      strip={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="button" onClick={hide} disabled={pending} className={primaryButtonClass}>
            {pending ? "Hiding…" : "Hide scores"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="font-semibold">{title}</p>
        {periods.length > 1 && (
          <fieldset>
            <legend className="sr-only">Which period</legend>
            {periods.map((p) => (
              <label key={p.id} className="flex min-h-10 items-center gap-2.5">
                <input type="radio" name="hide-period" checked={chosen.id === p.id} onChange={() => setChosen(p)} />
                {p.label}
              </label>
            ))}
          </fieldset>
        )}
        <p>
          Hide {chosen.label}’s scores? {chosen.count === 1 ? "1 student can" : `${chosen.count} students can`} see theirs now.
        </p>
        <p className="text-sm text-slate-600">
          Students won’t see their score, your comments or the answers, and their class grade leaves this out, until you share the scores again. Nothing is deleted.
        </p>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
      </div>
    </PopUp>
  );
}
