"use client";

import { useRef, useState } from "react";
import { calcText, calculate } from "@/lib/labs/stoichiometry/calc";

// A small calculator on the answer card, so nobody has to leave the lab (or
// a phone's screen) for one. It doesn't round: that's the student's job.

const KEYS = ["7", "8", "9", "÷", "4", "5", "6", "×", "1", "2", "3", "−", "0", ".", "⌫", "+"];

export function Calculator() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const n = calculate(text);
  const press = (k: string) => setText((t) => (k === "⌫" ? t.slice(0, -1) : (t + k).slice(0, 40)));
  return (
    <div className="mt-3 border-t border-slate-200 pt-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="min-h-9 text-sm font-medium text-brand-700 underline underline-offset-2" data-testid="calc-toggle">
        {open ? "Hide the calculator" : "Calculator"}
      </button>
      {open && (
        <div className="mt-1" role="group" aria-label="Calculator" data-testid="calculator">
          <div className="flex items-center gap-2">
            <input
              ref={box}
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, 40))}
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
              aria-label="Calculation"
              placeholder="5.60 ÷ 28.01"
              autoComplete="off"
              inputMode="decimal"
              className="min-w-0 flex-1 rounded-md border border-slate-400 bg-white px-2 py-1.5 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
              data-testid="calc-input"
            />
            <output className="min-w-24 text-right text-base font-semibold tabular-nums text-slate-900" aria-live="polite" data-testid="calc-result">
              {n === null ? "" : `= ${calcText(n)}`}
            </output>
          </div>
          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {KEYS.map((k) => (
              <button key={k} type="button" onClick={() => press(k)} aria-label={{ "⌫": "Delete", "÷": "Divide", "×": "Times", "−": "Minus", "+": "Plus" }[k] ?? k} className="min-h-9 rounded-md bg-slate-100 text-base font-semibold text-slate-900 ring-1 ring-slate-300 hover:bg-slate-200 max-sm:min-h-10">
                {k}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setText("")} className="mt-1.5 min-h-9 text-sm text-slate-700 underline underline-offset-2">
            Clear
          </button>
        </div>
      )}
    </div>
  );
}
