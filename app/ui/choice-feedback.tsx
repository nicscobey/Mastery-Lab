"use client";

import { useId } from "react";
import { inputClass } from "@/app/ui/form-styles";
import { MAX_CHOICE_FEEDBACK } from "@/lib/choice-feedback";
import { NO_FORM } from "@/lib/choices-answer";

// Feedback for each answer, in the question editor: one switch, and under
// each choice, while it's on, what a student who picks it is told.

export function FeedbackSwitch({ on, onChange, written }: { on: boolean; onChange: (on: boolean) => void; /** Some choice has words. */ written: boolean }) {
  const id = useId();
  return (
    <div className="space-y-1" data-testid="feedback-setting">
      <input type="hidden" name="feedback" value={on ? "on" : "off"} />
      <label htmlFor={id} className="flex items-center gap-2 text-sm font-medium text-slate-700">
        <input
          id={id}
          type="checkbox"
          role="switch"
          form={NO_FORM}
          checked={on}
          onChange={(e) => onChange(e.target.checked)}
          aria-describedby={`${id}-help`}
          className="size-4 accent-brand-600"
          data-testid="feedback-switch"
        />
        Feedback for each answer: {on ? "on" : "off"}
      </label>
      <p id={`${id}-help`} className="text-sm text-slate-500">
        {on
          ? "Students see it only for the answers they pick. You can leave any of them empty."
          : written
            ? "What you wrote is kept, and students don\u2019t see it."
            : "Tell students something different for each answer they could pick."}
      </p>
    </div>
  );
}

export function FeedbackField({ choice, value, on, onChange }: { /** "A", "True". */ choice: string; value: string; on: boolean; onChange: (said: string) => void }) {
  const id = useId();
  return (
    <>
      <input type="hidden" name="choice_feedback" value={value} />
      {on && (
        <div className="ml-11 flex flex-wrap items-center gap-x-3 gap-y-1">
          <label htmlFor={id} className="shrink-0 text-sm text-slate-600">
            If they choose this<span className="sr-only"> (choice {choice})</span>
          </label>
          <textarea
            id={id}
            form={NO_FORM}
            rows={1}
            maxLength={MAX_CHOICE_FEEDBACK}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="What would help a student who picks this?"
            className={`${inputClass} !mt-0 field-sizing-content min-w-56 flex-1 resize-none`}
            data-testid={`feedback-${choice}`}
          />
        </div>
      )}
    </>
  );
}
