"use client";

// A question with one right choice (docs/labs/lab-framework.md §12). The
// lab's scoring marks it; this only shows it and reports the choice.

export type ChoiceQuestionProps = {
  id: string;
  /** Before the question: "Salty asks (1 of 2):". */
  lead: string;
  text: string;
  choices: readonly string[];
  /** The chosen index, or null. */
  value: number | null;
  onChange: (index: number) => void;
};

export function ChoiceQuestion({ id, lead, text, choices, value, onChange }: ChoiceQuestionProps) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-semibold text-slate-900">
        {lead} <span className="font-normal">{text}</span>
      </legend>
      {choices.map((choice, i) => (
        <label key={choice} className="flex items-start gap-2 rounded-lg px-2 py-1 text-sm text-slate-800 hover:bg-slate-50">
          <input type="radio" name={id} checked={value === i} onChange={() => onChange(i)} className="mt-0.5 accent-brand-600" data-testid={`answer-${id}-${i}`} />
          {choice}
        </label>
      ))}
    </fieldset>
  );
}
