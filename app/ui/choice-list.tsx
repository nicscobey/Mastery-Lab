"use client";

import { useId } from "react";

/** One of a few answers, in a box with a line between them: each a radio button, its words, and a smaller line that says what it means. */
export function ChoiceList<T extends string>({
  label,
  hideLabel = false,
  choices,
  value,
  onChange,
  disabled = false,
  testId,
}: {
  label: string;
  hideLabel?: boolean;
  choices: { value: T; label: React.ReactNode; says?: React.ReactNode; children?: React.ReactNode }[];
  value: T | null;
  onChange: (v: T) => void;
  disabled?: boolean;
  testId?: string;
}) {
  const id = useId();
  return (
    <fieldset disabled={disabled} data-testid={testId}>
      <legend className={hideLabel ? "sr-only" : "mb-2 font-semibold text-slate-900"}>{label}</legend>
      <div className="divide-y divide-slate-300 overflow-hidden rounded-lg border border-slate-400 bg-white">
        {choices.map((c) => (
          <div key={c.value}>
            <label htmlFor={`${id}-${c.value}`} className={`flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-gray ${value === c.value ? "bg-brand-50" : ""}`}>
              <input
                id={`${id}-${c.value}`}
                type="radio"
                name={id}
                value={c.value}
                checked={value === c.value}
                onChange={() => onChange(c.value)}
                aria-describedby={c.says ? `${id}-${c.value}-says` : undefined}
                aria-labelledby={`${id}-${c.value}-label`}
                className="mt-0.5 size-4.5 shrink-0 accent-navy"
              />
              <span className="min-w-0 text-sm">
                <span id={`${id}-${c.value}-label`} className="block font-semibold text-slate-900">
                  {c.label}
                </span>
                {c.says && (
                  <span id={`${id}-${c.value}-says`} className="block text-slate-700">
                    {c.says}
                  </span>
                )}
              </span>
            </label>
            {value === c.value && c.children && <div className="px-3 pb-3 pl-10.5">{c.children}</div>}
          </div>
        ))}
      </div>
    </fieldset>
  );
}
