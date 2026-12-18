"use client";

import { forwardRef, useEffect, useRef, useState } from "react";

/**
 * The reading box, the same in every lab (docs/labs/unified-lab-ux.md,
 * "Record where you read"): it opens beside the instrument being read, with
 * the table cell already chosen (`cell`). The student types the value and
 * presses Enter; `onRecord` says whether it went in (if not, the lab says
 * why, through Salty or a note). The lab positions it (ScreenAnchor).
 */
export const ReadingBox = forwardRef<
  HTMLFormElement,
  {
    /** The cell it records into, as the student knows it ("Rough, initial reading"). */
    cell: string;
    unit: string;
    placeholder: string;
    /** The typed text as a number, or null if it isn't one this instrument can read. */
    parse: (text: string) => number | null;
    /** Shown when `parse` refuses it: what to type instead. */
    format: string;
    /** What the note under the box says until there's a problem. */
    hint?: string;
    /**
     * A digital instrument's display, copied large into the box (the
     * balance): what it shows now and whether it has settled. The student
     * still types it in. Analog readings (a meniscus) are read off the glass.
     */
    shows?: { label: string; text: string; steady: boolean };
    onRecord: (value: number) => boolean;
  }
>(function ReadingBox({ cell, unit, placeholder, parse, format, hint = "Read it at eye level, type it, then press Enter.", shows, onRecord }, ref) {
  const [entry, setEntry] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // Opened, or a new cell: the cursor goes in the box.
  useEffect(() => {
    setEntry("");
    setProblem(null);
    input.current?.focus({ preventScroll: true });
  }, [cell]);
  const submit = () => {
    if (entry.trim() === "") {
      setProblem("Type the reading first, then press Enter.");
      input.current?.focus();
      return;
    }
    const v = parse(entry);
    if (v === null) {
      setProblem(format);
      return;
    }
    setProblem(null);
    if (onRecord(v)) setEntry("");
  };
  return (
    <form
      ref={ref}
      className="pointer-events-auto absolute z-30 w-60 rounded-xl bg-white/95 p-3 shadow-xl ring-1 ring-slate-200"
      style={{ left: -9999, top: 0 }}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      data-testid="reading-box"
    >
      <label className="block text-sm font-semibold text-slate-900" htmlFor="reading-box-input">
        {cell}
      </label>
      {shows && (
        <div className="mt-2 rounded-lg bg-[#1d2a22] px-3 py-2" data-testid="reading-box-display">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-[#b8f5c4]/75">
            <span>{shows.label}</span>
            <span className="flex items-center gap-1.5" data-testid="reading-box-steady">
              <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${shows.steady ? "bg-[#b8f5c4]" : "border border-[#b8f5c4]/60"}`} />
              {shows.steady ? "Steady" : "Settling…"}
            </span>
          </div>
          <p className="mt-0.5 text-right font-mono text-3xl font-bold tabular-nums text-[#b8f5c4]" aria-hidden="true" data-testid="reading-box-shows">
            {shows.text} <span className="text-lg">{unit}</span>
          </p>
          {/* Said once it settles, not at every flicker on the way. */}
          <p className="sr-only" aria-live="polite">
            {shows.steady ? `${shows.label}: ${shows.text} ${unit}, steady.` : ""}
          </p>
        </div>
      )}
      <div className="mt-2 flex items-center gap-2">
        <input
          id="reading-box-input"
          ref={input}
          value={entry}
          onChange={(e) => {
            setEntry(e.target.value);
            setProblem(null);
          }}
          inputMode="decimal"
          autoComplete="off"
          placeholder={placeholder}
          aria-invalid={problem !== null}
          aria-describedby="reading-box-note"
          className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-right font-mono text-[15px] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
          data-testid="reading-box-input"
        />
        <span className="text-sm text-slate-600">{unit}</span>
        <button type="submit" className="ml-auto rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700" data-testid="reading-box-record">
          Record
        </button>
      </div>
      <p id="reading-box-note" className={`mt-1.5 text-xs ${problem ? "font-medium text-red-700" : "text-slate-500"}`} role={problem ? "alert" : undefined}>
        {problem ?? hint}
      </p>
    </form>
  );
});
