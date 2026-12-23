"use client";

import { useId } from "react";
import { LATE_CHOICES, type LateChoice } from "@/lib/late-policy";

/**
 * What the class does with late work, as three plain choices. Class setup
 * starts at full credit, marked Late; Class settings shows the class's own.
 * `children` sits under "Take points off" (the percent).
 */
export function LateChoiceField({
  value,
  onChange,
  name,
  hint,
  disabled,
  children,
}: {
  value: LateChoice;
  onChange: (v: LateChoice) => void;
  name?: string;
  hint?: string;
  disabled?: boolean;
  children?: React.ReactNode;
}) {
  const id = useId();
  return (
    <fieldset disabled={disabled} data-testid="late-choice">
      <legend className="text-sm font-medium text-slate-700">Late work</legend>
      {hint && <p className="mt-0.5 text-sm text-slate-500">{hint}</p>}
      <div className="mt-2 space-y-2">
        {LATE_CHOICES.map(([v, label, says]) => (
          <div key={v}>
            <div className="flex items-start gap-2.5">
              <input
                id={`${id}-${v}`}
                type="radio"
                name={name ?? `${id}-late`}
                value={v}
                checked={value === v}
                onChange={() => onChange(v)}
                aria-describedby={`${id}-${v}-says`}
                className="mt-1 size-4 accent-brand-600"
              />
              <div className="text-sm">
                <label htmlFor={`${id}-${v}`} className="font-medium text-slate-800">
                  {label}
                </label>
                <p id={`${id}-${v}-says`} className="text-slate-600">
                  {says}
                </p>
              </div>
            </div>
            {v === "off" && children && <div className="mt-2 ml-6.5">{children}</div>}
          </div>
        ))}
      </div>
    </fieldset>
  );
}
