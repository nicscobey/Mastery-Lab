"use client";

import { useId, useRef, useState } from "react";
import {
  BASIC_KEYS,
  evaluate,
  formatResult,
  pushHistory,
  scientificKeys,
  type AngleMode,
  type CalcKey,
} from "@/lib/calculator";

// The student calculator (docs/one-page-builder-design.md §10.1). Type or
// click: the keys insert into the same line at the cursor; Enter evaluates,
// Esc clears. Degrees by default. Results show 10 significant figures and are
// announced politely. No "Copy to answer": every question is multiple choice
// for now (decision in docs/review/builder-3.md).

type Entry = { line: string; result: string };

export function Calculator({ kind }: { kind: "basic" | "scientific" }) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [line, setLine] = useState("");
  const [result, setResult] = useState<{ text: string; error: boolean } | null>(null);
  const [ans, setAns] = useState(0);
  const [mode, setMode] = useState<AngleMode>("deg");
  const [second, setSecond] = useState(false);
  const [history, setHistory] = useState<Entry[]>([]);
  const keys = kind === "scientific" ? scientificKeys(second) : BASIC_KEYS;

  const equals = () => {
    if (!line.trim()) return;
    const r = evaluate(line, { mode, ans });
    if (r.ok) {
      const text = formatResult(r.value);
      setResult({ text, error: false });
      setAns(r.value);
      setHistory((h) => pushHistory(h, { line, result: text }));
    } else {
      setResult({ text: r.error, error: true });
    }
  };

  /** Types `text` at the cursor (or replaces the selection) and keeps focus in the line. */
  const insert = (text: string) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? line.length;
    const end = el?.selectionEnd ?? line.length;
    setLine(line.slice(0, start) + text + line.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + text.length, start + text.length);
    });
  };

  const press = (k: CalcKey) => {
    if (k.insert) {
      insert(k.insert);
      if (second) setSecond(false);
      return;
    }
    if (k.action === "equals") equals();
    else if (k.action === "clear") {
      setLine("");
      setResult(null);
    } else if (k.action === "back") {
      const el = inputRef.current;
      const start = el?.selectionStart ?? line.length;
      const end = el?.selectionEnd ?? line.length;
      const from = start === end ? Math.max(0, start - 1) : start;
      setLine(line.slice(0, from) + line.slice(end));
      requestAnimationFrame(() => {
        el?.focus();
        el?.setSelectionRange(from, from);
      });
    } else if (k.action === "second") setSecond(!second);
    else if (k.action === "negate") insert("−");
  };

  const keyClass = (k: CalcKey) => {
    const base = "h-10 rounded-lg text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500";
    const span = k.wide ? " col-span-2" : "";
    if (k.action === "equals") return `${base}${span} bg-brand-600 text-white hover:bg-brand-700`;
    if (k.action === "second" && second) return `${base}${span} bg-slate-900 text-white`;
    if (/^[0-9.]$/.test(k.label)) return `${base}${span} bg-white text-slate-900 ring-1 ring-slate-200 hover:bg-slate-50`;
    return `${base}${span} bg-slate-100 text-slate-800 hover:bg-slate-200`;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3" data-testid="calculator" data-kind={kind}>
      <div className="rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
        <label htmlFor={inputId} className="sr-only">
          Calculation
        </label>
        <input
          ref={inputRef}
          id={inputId}
          value={line}
          onChange={(e) => setLine(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              equals();
            } else if (e.key === "Escape" && line) {
              // Esc clears the line; with the line already empty it closes the window.
              e.preventDefault();
              e.stopPropagation();
              setLine("");
              setResult(null);
            }
          }}
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          // Typing here is allowed even where the page blocks copying and selecting.
          className="w-full bg-transparent font-mono text-base text-slate-900 outline-none select-text"
          placeholder="45.0/(22.99+35.45)"
          data-testid="calculator-input"
          data-autofocus
        />
        <p
          className={`min-h-7 text-right font-mono text-xl tabular-nums ${result?.error ? "text-sm text-red-700" : "text-slate-900"}`}
          role="status"
          aria-live="polite"
          data-testid="calculator-result"
        >
          {result ? (result.error ? result.text : `= ${result.text}`) : ""}
        </p>
      </div>

      {kind === "scientific" && (
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500">Angles:</span>
          <div role="radiogroup" aria-label="Angle mode" className="flex rounded-lg bg-slate-100 p-0.5">
            {(["deg", "rad"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onClick={() => setMode(m)}
                className={`rounded-md px-2 py-0.5 font-semibold ${mode === m ? "bg-white text-slate-900 shadow-xs" : "text-slate-500"}`}
                data-testid={`angle-${m}`}
              >
                {m.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className={`grid gap-1.5 ${kind === "scientific" ? "grid-cols-5" : "grid-cols-4"}`} role="group" aria-label="Calculator keys">
        {keys.map((k, i) => (
          <button
            key={`${k.label}-${i}`}
            type="button"
            onClick={() => press(k)}
            aria-label={k.aria}
            aria-pressed={k.action === "second" ? second : undefined}
            className={keyClass(k)}
          >
            {k.label}
          </button>
        ))}
      </div>

      {history.length > 0 && (
        <div>
          <p className="text-xs font-medium text-slate-500">History</p>
          <ol className="mt-1 space-y-0.5 text-xs" data-testid="calculator-history">
            {history.map((h, i) => (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => {
                    setLine(h.line);
                    inputRef.current?.focus();
                  }}
                  className="flex w-full justify-between gap-3 rounded px-1 py-0.5 text-left font-mono hover:bg-slate-100"
                  aria-label={`${h.line} equals ${h.result}. Use again`}
                >
                  <span className="truncate text-slate-600">{h.line}</span>
                  <span className="text-slate-900">{h.result}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
