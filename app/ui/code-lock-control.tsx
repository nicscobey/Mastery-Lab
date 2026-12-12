"use client";

import { useId, useState } from "react";
import { inputClass } from "@/app/ui/form-styles";
import { CODE_LOCK_DEFAULT, codeLockProblem } from "@/lib/assessment-page";

// "Lock after N wrong codes" (an assessment's Settings and the class's course
// defaults): a switch, and when on, how many wrong access codes lock a
// student out until the teacher lets them try again. Off by default; 5 when
// first turned on. Off: no lock, but after a wrong code the student waits 2
// seconds before the next try. `onChange` gets null (off) or a valid N; while the number
// typed isn't valid, nothing is saved and the row says why.

export function CodeLockControl({
  label,
  value,
  onChange,
  disabled = false,
  saved,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null, now: boolean) => void;
  disabled?: boolean;
  /** The saved check, shown while the number is valid. */
  saved: React.ReactNode;
}) {
  const id = useId();
  const [text, setText] = useState(String(value ?? CODE_LOCK_DEFAULT));
  const on = value !== null;
  const problem = on ? codeLockProblem(text) : null;
  return (
    <>
      <input
        id={`${id}-switch`}
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={on}
        disabled={disabled}
        data-testid="code-lock-switch"
        onChange={(e) => {
          if (!e.target.checked) return onChange(null, true);
          const n = codeLockProblem(text) ? CODE_LOCK_DEFAULT : Number(text.trim());
          setText(String(n));
          onChange(n, true);
        }}
        className="size-4 accent-brand-600"
      />
      <span className="text-sm text-slate-600">{on ? "On" : "Off"}</span>
      {on && (
        <span className="flex items-center gap-2 text-sm text-slate-700">
          after
          <input
            id={`${id}-n`}
            inputMode="numeric"
            aria-label="Wrong codes before the lock"
            value={text}
            disabled={disabled}
            aria-invalid={problem ? true : undefined}
            data-testid="code-lock-count"
            onChange={(e) => {
              setText(e.target.value);
              if (!codeLockProblem(e.target.value)) onChange(Number(e.target.value.trim()), false);
            }}
            className={`${inputClass} mt-0 w-16 text-right`}
          />
          wrong codes
        </span>
      )}
      {problem ? <span className="text-xs font-medium text-red-700">Not saved: {problem}</span> : saved}
    </>
  );
}
