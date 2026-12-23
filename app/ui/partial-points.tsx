"use client";

import { useId, useState } from "react";
import { NO_FORM } from "@/lib/choices-answer";

// "Partial points on tests", on one question: on (each right part earns its
// share) or off (all or nothing). The form gets "partPoints": "on" or "off".
// How many points it's worth is set in the assessment.

export function PartialPoints({ initial, on: onText, off: offText }: { initial: boolean; on: string; off: string }) {
  const id = useId();
  const [on, setOn] = useState(initial);
  return (
    <div className="space-y-1" data-testid="partial-points">
      <input type="hidden" name="partPoints" value={on ? "on" : "off"} />
      <label htmlFor={id} className="flex items-center gap-2 text-sm font-medium text-slate-700">
        <input
          id={id}
          type="checkbox"
          role="switch"
          form={NO_FORM}
          checked={on}
          onChange={(e) => setOn(e.target.checked)}
          aria-describedby={`${id}-help`}
          className="size-4 accent-brand-600"
          data-testid="partial-points-switch"
        />
        Partial points on tests: {on ? "on" : "off"}
      </label>
      <p id={`${id}-help`} className="text-sm text-slate-500">
        {on ? onText : offText} In practice, the whole question must be right either way.
      </p>
    </div>
  );
}

export const BLANKS_PARTS = {
  on: "Each right blank earns its share: 2 of 3 right on a 3 point question earns 2 points.",
  off: "Every blank must be right to earn the points.",
};
export const CHOICES_PARTS = {
  on: "Each right answer ticked earns its share, and each wrong one takes a share away.",
  off: "Every right answer, and nothing else, must be ticked to earn the points.",
};
