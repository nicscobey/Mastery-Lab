"use client";

import { useId, useState } from "react";
import { inputClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { num, parseScore } from "@/lib/grader";

/**
 * "Override the score": the teacher's own final score over the rubric's
 * (docs/rubrics-design.md, "The teacher's own score"). Offered once every row
 * is scored. Sits in a wrapping row of buttons; open, it takes the whole width.
 */
export function OwnScore({
  who,
  gives,
  outOf,
  most,
  own,
  counts,
  seenBy,
  onOwn,
}: {
  /** "Ana's", or "Student 2's". */
  who: string;
  /** What the rubric gives; null until every row is scored. */
  gives: number | null;
  outOf: number;
  /** The highest score that can be typed. */
  most: number;
  own: number | null;
  /** The score counts now. */
  counts: boolean;
  /** "Students", or "Students and observers". */
  seenBy: string;
  /** `wait`: still typing. */
  onOwn: (own: number | null, wait: boolean) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(own !== null);
  const [text, setText] = useState(own === null ? "" : num(own));
  const [error, setError] = useState<string | null>(null);
  if (!open)
    return gives === null ? null : (
      <button type="button" className={smallSecondaryButtonClass} onClick={() => setOpen(true)} data-testid="override-score">
        Override the score
      </button>
    );
  const type = (t: string) => {
    setText(t);
    const r = parseScore(t, most);
    setError(r.ok ? null : r.message);
    if (r.ok) onOwn(r.value, true);
  };
  return (
    <div className="w-full space-y-1.5 rounded-lg bg-slate-50 px-3 py-2.5" data-testid="own-score">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="text-sm font-medium text-slate-800">
          Final score
        </label>
        <span className="w-20">
          <input
            id={id}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            autoFocus={own === null && text === ""}
            value={text}
            onChange={(e) => type(e.target.value)}
            className={`${inputClass} mt-0 text-right tabular-nums`}
            aria-label={`${who} final score, out of ${num(outOf)}`}
            aria-describedby={`${id}-says`}
            aria-invalid={error ? true : undefined}
          />
        </span>
        <span className="text-sm text-slate-700">of {num(outOf)}</span>
        <button
          type="button"
          className={`${smallSecondaryButtonClass} ml-auto`}
          onClick={() => {
            setOpen(false);
            setText("");
            setError(null);
            if (own !== null) onOwn(null, false);
          }}
        >
          Use the rubric&rsquo;s score
        </button>
      </div>
      <p id={`${id}-says`} className="text-sm text-slate-700">
        {gives !== null
          ? `The rubric gives ${num(gives)} of ${num(outOf)}. ${own === null || own === gives ? "Type the score that should count." : `The final score counts. ${seenBy} see both.`}`
          : counts
            ? "You typed this score before every row was scored."
            : "Score every row to make this count."}
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
