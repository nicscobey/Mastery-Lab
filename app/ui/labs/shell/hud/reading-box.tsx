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
    onRecord: (value: number) => boolean;
  }
>(function ReadingBox({ cell, unit, placeholder, parse, format, hint = "Read it at eye level, type it, then press Enter.", onRecord }, ref) {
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
