"use client";

import { inputClass } from "@/app/ui/form-styles";

// A calculation the student types with its units (docs/labs/lab-framework.md
// §12), and under it what the last "Check my answers" found. The lab's
// scoring decides right or wrong; this only shows it.

export type AnswerCheck = {
  /** Checks that count. */
  tries: number;
  right: boolean;
  /** No more checks: right, or out of checks. */
  locked: boolean;
  /** What the last check found off (null when right or never checked). */
  off: "number" | "unit" | "sigfigs" | null;
  /** The answer as last checked (null if never checked). */
  lastText: string | null;
};

export type AnswerBoxProps = {
  id: string;
  label: string;
  hint: string;
  placeholder: string;
  value: string;
  onChange: (text: string) => void;
  check: AnswerCheck;
  /** Checks each answer gets. */
  maxChecks: number;
  /** "decimal places" instead of "significant figures" when the precision is off (an average of readings). */
  places?: boolean;
  autoFocus?: boolean;
};

export function AnswerBox({ id, label, hint, placeholder, value, onChange, check, maxChecks, places = false, autoFocus }: AnswerBoxProps) {
  return (
    <div>
      <label className="block text-sm font-medium text-slate-800">
        {label}
        <span className="block text-xs font-normal text-slate-500">{hint}</span>
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus}
          value={value}
          readOnly={check.locked}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={`${inputClass} ${check.right ? "border-[#007a37] bg-green-50" : check.locked ? "bg-slate-100 text-slate-600" : ""}`}
          aria-describedby={check.tries ? `${id}-check` : undefined}
          data-testid={`answer-${id}`}
        />
      </label>
      {check.tries > 0 && <CheckNote id={`${id}-check`} check={check} maxChecks={maxChecks} places={places} changed={value.trim() !== check.lastText} />}
    </div>
  );
}

const OFF: Record<NonNullable<AnswerCheck["off"]>, string> = {
  number: "the number is off.",
  unit: "the number's right; check the units.",
  sigfigs: "the number's right; check the significant figures.",
};

/** Under a checked answer: right, or what's off and how many checks are left. */
function CheckNote({ id, check, maxChecks, places, changed }: { id: string; check: AnswerCheck; maxChecks: number; places: boolean; changed: boolean }) {
  if (check.right) {
    return (
      <p id={id} className="mt-1 text-xs font-semibold text-[#007a37]" data-testid={`${id}-result`}>
        ✓ Right
      </p>
    );
  }
  const left = maxChecks - check.tries;
  const off = check.off === "sigfigs" && places ? "the number's right; check the decimal places." : check.off ? OFF[check.off] : "";
  return (
    <p id={id} className="mt-1 text-xs text-amber-800" data-testid={`${id}-result`}>
      <span className="font-semibold">Not quite</span>
      {changed && !check.locked ? " (before your change)" : ""}: {off}{" "}
      {check.locked ? "No checks left: this answer is marked as it is." : `${left} ${left === 1 ? "check" : "checks"} left.`}
    </p>
  );
}
