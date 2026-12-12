"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import {
  DEFAULT_PRINT_OPTIONS,
  keyVersions,
  parsePrintCount,
  printSummary,
  versionsWarning,
  type PrintMode,
  type PrintOptions,
} from "@/lib/print";
import { createPrintSet } from "@/lib/print-actions";
import type { PrintSetSummary } from "@/lib/print-data";

// Print… in the assessment's header (docs/one-page-builder-design.md §11):
// student copies (one version for everyone, or a different version on every
// copy), answer keys, what goes on each copy, a preview of a page, and the
// saved print sets. "Make PDFs" saves the set, then offers two pages to print
// or save as PDF: the student copies and the keys, so keys never end up in
// the student stack.

const printPagePath = (testId: string, setId: string, part: "copies" | "keys") => `/print/tests/${testId}/${setId}?part=${part}`;

const ON_EACH_COPY: [keyof Omit<PrintOptions, "keys" | "summary">, string][] = [
  ["name_lines", "Name, period and date lines"],
  ["instructions", "Instructions"],
  ["points", "Points for each question"],
  ["work_space", "Space to show work"],
  ["sheets", "The reference sheets, at the end"],
];

export function PrintDialog({
  courseId,
  testId,
  title,
  hasRandomBlocks,
  questionCount,
  draftCount,
  hasInstructions,
  sheetCount,
  sample,
  sets,
}: {
  courseId: string;
  testId: string;
  title: string;
  hasRandomBlocks: boolean;
  questionCount: number;
  draftCount: number;
  hasInstructions: boolean;
  sheetCount: number;
  /** The first question, for the preview. */
  sample: { prompt: string; choices: string[] } | null;
  sets: PrintSetSummary[];
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={buttonRef} type="button" className={secondaryButtonClass} onClick={() => setOpen(true)} data-testid="print-button">
        Print…
      </button>
      {open &&
        // On the page's body: the builder's header has a backdrop blur, which traps fixed children.
        createPortal(
        <PrintPanel
          courseId={courseId}
          testId={testId}
          title={title}
          hasRandomBlocks={hasRandomBlocks}
          questionCount={questionCount}
          draftCount={draftCount}
          hasInstructions={hasInstructions}
          sheetCount={sheetCount}
          sample={sample}
          sets={sets}
          onClose={() => {
            setOpen(false);
            buttonRef.current?.focus();
          }}
        />,
          document.body,
        )}
    </>
  );
}

function PrintPanel({
  courseId,
  testId,
  title,
  hasRandomBlocks,
  questionCount,
  draftCount,
  hasInstructions,
  sheetCount,
  sample,
  sets,
  onClose,
}: {
  courseId: string;
  testId: string;
  title: string;
  hasRandomBlocks: boolean;
  questionCount: number;
  draftCount: number;
  hasInstructions: boolean;
  sheetCount: number;
  sample: { prompt: string; choices: string[] } | null;
  sets: PrintSetSummary[];
  onClose: () => void;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<PrintMode>("same");
  const [copies, setCopies] = useState("30");
  const [versions, setVersions] = useState("4");
  const [options, setOptions] = useState<PrintOptions>(DEFAULT_PRINT_OPTIONS);
  const [made, setMade] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const countText = mode === "same" ? copies : versions;
  const count = parsePrintCount(countText);
  const warning = versionsWarning(mode, hasRandomBlocks);
  const keyCount = count ? keyVersions(mode, count, options.keys).length : 0;

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("input")?.focus();
  }, []);

  // Any change means a new set: the saved one no longer matches.
  const flag = (k: keyof Omit<PrintOptions, "keys">, on: boolean) => {
    setOptions((o) => ({ ...o, [k]: on }));
    setMade(null);
  };
  const setKeys = (keys: PrintOptions["keys"]) => {
    setOptions((o) => ({ ...o, keys }));
    setMade(null);
  };
  const pick = (m: PrintMode) => {
    setMode(m);
    setMade(null);
  };

  const make = () => {
    if (!count) return;
    setError(null);
    start(async () => {
      const r = await createPrintSet(courseId, testId, mode, count, options);
      if (r.error || !r.setId) setError(r.error ?? "Couldn't save the print set.");
      else setMade(r.setId);
    });
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 sm:p-8" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        className="w-full max-w-4xl rounded-2xl bg-white shadow-2xl"
        data-testid="print-dialog"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 id={`${id}-title`} className="text-lg font-semibold text-slate-900">
            Print {title}
          </h2>
          <button type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100" aria-label="Close">
            ✕
          </button>
        </div>

        <div className="grid gap-6 p-6 md:grid-cols-[1fr_16rem]">
          <div className="space-y-6">
            <fieldset>
              <legend className="text-sm font-semibold text-slate-900">Student copies</legend>
              <div className="mt-2 space-y-2 text-sm text-slate-800">
                <label className="flex flex-wrap items-center gap-2">
                  <input type="radio" name={`${id}-mode`} checked={mode === "same"} onChange={() => pick("same")} />
                  Same version for everyone:
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={copies}
                    onChange={(e) => {
                      setCopies(e.target.value);
                      pick("same");
                    }}
                    className={`${inputClass} w-20`}
                    aria-label="How many copies"
                    data-testid="print-copies"
                  />
                  copies
                </label>
                <label className="flex flex-wrap items-center gap-2">
                  <input type="radio" name={`${id}-mode`} checked={mode === "versions"} onChange={() => pick("versions")} data-testid="print-mode-versions" />
                  A different version on every copy:
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={versions}
                    onChange={(e) => {
                      setVersions(e.target.value);
                      pick("versions");
                    }}
                    className={`${inputClass} w-20`}
                    aria-label="How many versions"
                    data-testid="print-versions"
                  />
                  versions
                </label>
                {mode === "versions" && (
                  <p className="text-xs text-slate-500">
                    Each version shuffles the questions and choices{hasRandomBlocks ? " and draws its own random questions" : ""}. &ldquo;Version 7&rdquo; is printed on every page.
                  </p>
                )}
                {warning && (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800" data-testid="print-warning">
                    {warning}
                  </p>
                )}
                {draftCount > 0 && (
                  <p className="text-xs text-slate-500" data-testid="print-drafts">
                    {draftCount === 1
                      ? "1 question is a draft: it prints as it is now and stays a draft, so if you edit it, printing this set again shows the edit."
                      : `${draftCount} questions are drafts: they print as they are now and stay drafts, so if you edit one, printing this set again shows the edit.`}
                  </p>
                )}
                {count === null && <p className="text-xs font-medium text-red-700">Enter a number from 1 to 200.</p>}
              </div>
            </fieldset>

            <fieldset>
              <legend className="text-sm font-semibold text-slate-900">Answer key</legend>
              <div className="mt-2 space-y-2 text-sm text-slate-800">
                {mode === "same" ? (
                  <p className="text-slate-600">One key.</p>
                ) : (
                  <>
                    <label className="flex items-center gap-2">
                      <input type="radio" name={`${id}-keys`} checked={options.keys === "per_version"} onChange={() => setKeys("per_version")} />
                      One key per version
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="radio" name={`${id}-keys`} checked={options.keys === "one"} onChange={() => setKeys("one")} />
                      One key (version 1)
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={options.summary} onChange={(e) => flag("summary", e.target.checked)} data-testid="print-summary" />
                      A one-page summary grid of every version&rsquo;s answers
                    </label>
                  </>
                )}
              </div>
            </fieldset>

            <fieldset>
              <legend className="text-sm font-semibold text-slate-900">On each copy</legend>
              <div className="mt-2 grid gap-2 text-sm text-slate-800 sm:grid-cols-2">
                {ON_EACH_COPY.filter(([k]) => (k !== "instructions" || hasInstructions) && (k !== "sheets" || sheetCount > 0)).map(([k, label]) => (
                  <label key={k} className="flex items-center gap-2">
                    <input type="checkbox" checked={options[k]} onChange={(e) => flag(k, e.target.checked)} />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>

            {sets.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Printed before</h3>
                <ul className="mt-2 divide-y divide-slate-100 text-sm" data-testid="print-sets">
                  {sets.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                      <span className="text-slate-500">{new Date(s.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                      <span className="min-w-0 flex-1 text-slate-800">{printSummary(s.mode, s.count)}</span>
                      <Link href={printPagePath(testId, s.id, "copies")} target="_blank" className="font-medium text-brand-700 hover:text-brand-800">
                        Copies
                      </Link>
                      <Link href={printPagePath(testId, s.id, "keys")} target="_blank" className="font-medium text-brand-700 hover:text-brand-800">
                        Keys
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <PagePreview options={options} mode={mode} title={title} sample={sample} questionCount={questionCount} sheetCount={sheetCount} />
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 px-6 py-4">
          {made ? (
            <>
              <p className="w-full text-sm text-emerald-700" role="status" data-testid="print-made">
                ✓ Saved. Open each one and print it or save it as a PDF.
              </p>
              <Link href={printPagePath(testId, made, "copies")} target="_blank" className={primaryButtonClass} data-testid="print-open-copies">
                Student copies
              </Link>
              <Link href={printPagePath(testId, made, "keys")} target="_blank" className={secondaryButtonClass} data-testid="print-open-keys">
                {keyCount === 1 ? "Answer key" : `${keyCount} answer keys`}
                {options.summary && mode === "versions" ? " + summary" : ""}
              </Link>
            </>
          ) : (
            <>
              <span className="min-w-0 flex-1 text-sm text-slate-600" data-testid="print-plan">
                {count ? `${printSummary(mode, count)} · ${keyCount === 1 ? "1 key" : `${keyCount} keys`}` : ""}
              </span>
              <button type="button" className={primaryButtonClass} disabled={!count || pending || questionCount === 0} onClick={make} data-testid="print-make">
                {pending ? "Making…" : "Make PDFs"}
              </button>
            </>
          )}
          {questionCount === 0 && <p className="w-full text-sm text-red-700">Add questions before printing.</p>}
          {error && (
            <p className="w-full text-sm font-medium text-red-700" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** A small picture of the first page, following the options. */
function PagePreview({
  options,
  mode,
  title,
  sample,
  questionCount,
  sheetCount,
}: {
  options: PrintOptions;
  mode: PrintMode;
  title: string;
  sample: { prompt: string; choices: string[] } | null;
  questionCount: number;
  sheetCount: number;
}) {
  const line = "h-px flex-1 bg-slate-400";
  return (
    <figure className="self-start" data-testid="print-preview">
      <div className="aspect-[8.5/11] overflow-hidden rounded border border-slate-300 bg-white p-4 text-[9px] leading-tight text-slate-800 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <p className="font-semibold">{title}</p>
          {mode === "versions" && <p className="shrink-0 text-slate-500">Version 1</p>}
        </div>
        {options.name_lines && (
          <div className="mt-2 space-y-1.5" data-testid="preview-name-lines">
            {["Name", "Period", "Date"].map((l) => (
              <div key={l} className="flex items-end gap-1">
                <span>{l}</span>
                <span className={line} />
              </div>
            ))}
          </div>
        )}
        {options.instructions && <div className="mt-2 h-4 rounded-sm bg-slate-100" aria-label="Instructions" />}
        <div className="mt-3 space-y-3">
          {[0, 1].slice(0, Math.max(1, Math.min(2, questionCount))).map((i) => (
            <div key={i}>
              <p>
                <span className="font-semibold">{i + 1}.</span> {i === 0 && sample ? sample.prompt.slice(0, 80) : "…"}
                {options.points && <span className="text-slate-500"> (1 pt)</span>}
              </p>
              <ol className="mt-1 space-y-0.5 pl-3">
                {(i === 0 && sample?.choices.length ? sample.choices : ["", "", "", ""]).slice(0, 4).map((c, j) => (
                  <li key={j}>
                    {"ABCD"[j]}. {c.slice(0, 40)}
                  </li>
                ))}
              </ol>
              {options.work_space && <div className="mt-1 h-6 rounded-sm border border-dashed border-slate-300" />}
            </div>
          ))}
        </div>
      </div>
      <figcaption className="mt-2 text-xs text-slate-500">
        Page 1{options.sheets && sheetCount > 0 ? `, then ${sheetCount === 1 ? "the reference sheet" : `${sheetCount} reference sheets`}` : ""}.
      </figcaption>
    </figure>
  );
}
