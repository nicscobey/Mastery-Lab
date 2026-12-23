"use client";

import { useId, useRef } from "react";
import { inputClass } from "@/app/ui/form-styles";
import { NumberKeys } from "@/app/ui/number-keys";
import { CANT_READ, flipSign, readNumber, showNumber, type Reading } from "@/lib/number-answer";

// A student's answer to a number question (docs/number-and-picture-questions-design.md,
// "Student: answering one"): the number, an optional "× 10^" box, and a
// units box when the teacher asks for units. "You entered: …" shows how
// STEMwise read it before checking; what can't be read never counts.

export type TypedAnswer = { number: string; exponent: string; unit: string };
export const EMPTY_ANSWER: TypedAnswer = { number: "", exponent: "", unit: "" };

/** What the boxes say, read: the plain form and the unit (null when it can't be read, or nothing's typed). */
export function readAnswer(a: TypedAnswer, asksUnit: boolean): Reading | null {
  if (!a.number.trim()) return null;
  const r = readNumber(a.number, a.exponent);
  if (!r) return null;
  // A unit typed into the number box counts when there's none in the units box.
  const unit = asksUnit ? a.unit.trim().replace(/\s+/g, " ") || r.unit : null;
  return { plain: r.plain, unit: unit || null };
}

export function NumberAnswerInput({
  value,
  onChange,
  asksUnit,
  disabled,
  onEnter,
}: {
  value: TypedAnswer;
  onChange: (next: TypedAnswer) => void;
  asksUnit: boolean;
  disabled?: boolean;
  /** Enter in a box (checks the answer). */
  onEnter?: () => void;
}) {
  const id = useId();
  const numberBox = useRef<HTMLInputElement>(null);
  const powerBox = useRef<HTMLInputElement>(null);
  // Which box ± changes: the one typed in last.
  const last = useRef<"number" | "exponent">("number");
  const reading = readAnswer(value, asksUnit);
  const typed = value.number.trim() !== "";
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && onEnter) {
      e.preventDefault();
      onEnter();
    }
  };
  return (
    <div className="space-y-2" data-testid="number-answer">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <div className="min-w-0 space-y-2 sm:flex-1">
          <label className="block">
            <span className="block text-sm font-medium text-slate-700">Your answer</span>
            <input
              ref={numberBox}
              id={`${id}-n`}
              onFocus={() => (last.current = "number")}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              value={value.number}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, number: e.target.value })}
              onKeyDown={keys}
              aria-describedby={`${id}-read`}
              className={`${inputClass} mt-1`}
              data-testid="number-answer-value"
            />
          </label>
          {!disabled && (
            <NumberKeys
              onSign={() => {
                onChange({ ...value, [last.current]: flipSign(value[last.current]) });
                (last.current === "number" ? numberBox : powerBox).current?.focus();
              }}
              onPower={() => powerBox.current?.focus()}
            />
          )}
        </div>
        <label className="block sm:w-28">
          <span className="block text-sm font-medium text-slate-700">
            × 10^ <span className="font-normal text-slate-500">(optional)</span>
          </span>
          <input
            ref={powerBox}
            onFocus={() => (last.current = "exponent")}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={value.exponent}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, exponent: e.target.value })}
            onKeyDown={keys}
            aria-describedby={`${id}-read`}
            className={`${inputClass} mt-1`}
            data-testid="number-answer-exponent"
          />
        </label>
        {asksUnit && (
          <label className="block sm:w-32">
            <span className="block text-sm font-medium text-slate-700">Units</span>
            <input
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={value.unit}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, unit: e.target.value })}
              onKeyDown={keys}
              aria-describedby={`${id}-read`}
              className={`${inputClass} mt-1`}
              data-testid="number-answer-unit"
            />
          </label>
        )}
      </div>
      <p id={`${id}-read`} className={`text-sm ${typed && !reading ? "text-red-700" : "text-slate-600"}`} aria-live="polite" data-testid="number-answer-read">
        {!typed ? "\u00a0" : reading ? <>You entered: {showNumber(reading.plain)}{reading.unit ? ` ${reading.unit}` : ""}</> : CANT_READ}
      </p>
    </div>
  );
}
