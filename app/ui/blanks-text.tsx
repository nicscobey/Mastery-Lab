"use client";

import "katex/dist/katex.min.css";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { NumberKeys } from "@/app/ui/number-keys";
import { renderMath } from "@/lib/katex-math";
import { addPower, flipSign } from "@/lib/number-answer";
import type { PictureMap } from "@/lib/question-pictures";
import { renderRich } from "@/lib/rich-render";
import type { BlankLayout } from "@/lib/blanks-answer";
import { richFromPlain } from "@/lib/question-rich";

// A Fill in the blanks question as a student sees it (K3, design step 2):
// the sentence with a small box (typed and number blanks) or menu
// (dropdowns) in each blank's place. Each one is named for screen readers
// ("Blank 2 of 3"); Tab moves between them; Enter checks. A number blank
// brings up the number keyboard on a phone, with ± and × 10ⁿ under the
// sentence, which that keyboard can be missing. Word bank blanks share a
// list of words under the sentence: tap one to put it in the blank being
// filled (the next empty one), or choose it from the blank's menu. After checking: a green tick on
// a right blank, a red outline on a wrong one, and the right answer beside it.

const slot = (n: number) => `<span class="blank-slot" data-blank-slot="${n}"></span>`;

export function BlanksText({
  html,
  text,
  pictures,
  layout,
  values,
  onChange,
  onEnter,
  disabled = false,
  results,
  shown,
  testId = "blanks-text",
  className = "",
}: {
  html: string | null | undefined;
  /** The plain text, for a question with no rich version. */
  text: string;
  pictures?: PictureMap;
  layout: BlankLayout[];
  values: string[];
  onChange?: (index: number, value: string) => void;
  /** Enter in a box: check the answer. */
  onEnter?: () => void;
  disabled?: boolean;
  /** After checking: each blank right or wrong. */
  results?: (boolean | null)[] | null;
  /** The right answers to show beside wrong blanks. */
  shown?: string[] | null;
  testId?: string;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState<HTMLElement[]>([]);
  const source = html || richFromPlain(text, "question").replace(/\[blank (\d{1,2})\]/g, '<span data-blank="$1"></span>');
  const out = renderRich(source, "question", renderMath, { pictures, blank: slot });

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setSlots([...el.querySelectorAll<HTMLElement>("[data-blank-slot]")]);
  }, [out]);

  const total = layout.length;
  // The number keys type into the number blank used last (the first one until then).
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const lastNumber = useRef<number | null>(null);
  // The word bank: a tapped word goes in the bank blank used last, or the next empty one.
  const bank = layout.find((b) => b.kind === "bank")?.options ?? [];
  const lastBank = useRef<number | null>(null);
  const placeWord = (word: string) => {
    const empty = layout.findIndex((b, i) => b.kind === "bank" && !values[i]);
    const i = lastBank.current ?? empty;
    if (i < 0) return;
    onChange?.(i, word);
    lastBank.current = null;
  };
  const hasNumber = !disabled && !!onChange && layout.some((b) => b.kind === "number");
  const press = (change: (text: string) => string) => {
    const i = lastNumber.current ?? layout.findIndex((b) => b.kind === "number");
    onChange?.(i, change(values[i] ?? ""));
    inputs.current[i]?.focus();
  };
  return (
    <>
      <div ref={box} className={`rich-text leading-9 text-slate-900 ${className}`} data-testid={testId} dangerouslySetInnerHTML={{ __html: out }} />
      {slots.map((el, i) => {
        const b = layout[i];
        if (!b) return null;
        const value = values[i] ?? "";
        const right = results?.[i];
        const tone = right === true ? "border-accent-600 bg-accent-50" : right === false ? "border-red-600 bg-red-50 ring-1 ring-red-600" : "border-slate-400 bg-white";
        const label = `Blank ${i + 1} of ${total}`;
        const control =
          b.kind === "dropdown" || b.kind === "bank" ? (
            <select
              onFocus={() => {
                if (b.kind === "bank") lastBank.current = i;
              }}
              value={value}
              disabled={disabled}
              aria-label={label}
              onChange={(e) => {
                lastBank.current = null;
                onChange?.(i, e.target.value);
              }}
              className={`mx-0.5 inline-block max-w-full rounded-md border px-1.5 py-0.5 align-baseline text-base ${tone}`}
              data-testid={`blank-${i + 1}`}
            >
              <option value="">Choose…</option>
              {(b.options ?? []).map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          ) : (
            <input
              ref={(node) => {
                inputs.current[i] = node;
              }}
              onFocus={() => {
                if (b.kind === "number") lastNumber.current = i;
              }}
              type="text"
              value={value}
              disabled={disabled}
              aria-label={label}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              inputMode={b.kind === "number" ? "decimal" : "text"}
              maxLength={500}
              onChange={(e) => onChange?.(i, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onEnter?.();
                }
              }}
              // A percentage in the width itself would leave a gap after the box.
              style={{ width: `${(b.width ?? 10) + 1}ch`, maxWidth: "100%" }}
              className={`mx-0.5 inline-block rounded-md border px-1.5 py-0.5 align-baseline text-base ${tone}`}
              data-testid={`blank-${i + 1}`}
            />
          );
        return createPortal(
          <span className="inline-flex flex-wrap items-baseline gap-1" key={i}>
            {control}
            {right === true && (
              <span className="text-accent-700" aria-label="right">
                ✓
              </span>
            )}
            {right === false && shown?.[i] ? (
              <span className="text-sm font-medium text-accent-800" data-testid={`blank-answer-${i + 1}`}>
                <span className="sr-only">The answer: </span>
                {shown[i]}
              </span>
            ) : null}
          </span>,
          el,
          `blank-${i}`,
        );
      })}
      {bank.length > 0 && !results && (
        <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Word bank" data-testid="word-bank">
          <span className="text-sm font-medium text-slate-700">Word bank</span>
          {bank.map((word) => {
            const used = values.some((v, i) => layout[i]?.kind === "bank" && v === word);
            return (
              <button
                key={word}
                type="button"
                disabled={disabled || !onChange}
                onClick={() => placeWord(word)}
                className={`${smallSecondaryButtonClass} ${used ? "opacity-60" : ""}`}
                aria-label={used ? `${word}, used` : word}
              >
                {word}
              </button>
            );
          })}
        </div>
      )}
      {hasNumber && <NumberKeys onSign={() => press(flipSign)} onPower={() => press(addPower)} />}
    </>
  );
}
