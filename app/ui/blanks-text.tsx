"use client";

import "katex/dist/katex.min.css";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { renderMath } from "@/lib/katex-math";
import type { PictureMap } from "@/lib/question-pictures";
import { renderRich } from "@/lib/rich-render";
import { BLANK_LINE, type BlankLayout } from "@/lib/blanks-answer";
import { richFromPlain } from "@/lib/question-rich";

// A Fill in the blanks question as a student sees it (K3, design step 2):
// the sentence with a small box (typed and number blanks) or menu
// (dropdowns) in each blank's place. Each one is named for screen readers
// ("Blank 2 of 3"); Tab moves between them; Enter checks. A number blank
// brings up the number keyboard on a phone. After checking: a green tick on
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
          b.kind === "dropdown" ? (
            <select
              value={value}
              disabled={disabled}
              aria-label={label}
              onChange={(e) => onChange?.(i, e.target.value)}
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
              style={{ width: `min(100%, ${(b.width ?? 10) + 1}ch)` }}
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
    </>
  );
}

/** A Fill in the blanks question on paper or in a list: lines, menus as "(a / b / c)", or the answers in place. */
export function blanksPrinted(layout: BlankLayout[] | null | undefined, answers?: (string | null)[] | null) {
  return (n: number) => {
    const b = layout?.[n - 1];
    const a = answers?.[n - 1];
    if (a) return `<span class="blank-filled"><u>${escapeText(a)}</u></span>`;
    if (b?.kind === "dropdown" && b.options) return `<span class="blank-options">(${b.options.map(escapeText).join(" / ")})</span>`;
    return `<span class="blank-line" aria-label="Blank ${n}">${BLANK_LINE}</span>`;
  };
}

const escapeText = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
