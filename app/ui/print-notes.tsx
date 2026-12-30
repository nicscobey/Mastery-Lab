"use client";

import Link from "next/link";
import { Fragment, useCallback, useState, useSyncExternalStore, type ReactNode } from "react";
import { OverPage } from "@/app/ui/over-page";
import { PaperPages } from "@/app/ui/paper-pages";
import { PrintNow } from "@/app/ui/print-now";

// Notes made here, ready to print (docs/made-notes-design.md §4): what to
// print, in black and white or in color, and the pages as they come out.
// Black and white unless this browser printed in color last time.

type Ink = "bw" | "color";
const KEPT = "notes-ink";
const CHANGED = "notes-ink-changed";
const watch = (on: () => void) => {
  window.addEventListener(CHANGED, on);
  window.addEventListener("storage", on);
  return () => {
    window.removeEventListener(CHANGED, on);
    window.removeEventListener("storage", on);
  };
};
/** For this page, where the browser keeps nothing. */
let picked: Ink | null = null;
const inkNow = (): Ink => {
  try {
    return localStorage.getItem(KEPT) === "color" ? "color" : "bw";
  } catch {
    return picked ?? "bw";
  }
};
const setInk = (ink: Ink) => {
  picked = ink;
  try {
    localStorage.setItem(KEPT, ink);
  } catch {}
  window.dispatchEvent(new Event(CHANGED));
};

export function PrintNotes({ title, choices, look, children }: { title: string; choices: { label: string; href: string; here: boolean }[]; look?: string; children: ReactNode }) {
  const ink = useSyncExternalStore<Ink>(watch, inkNow, () => "bw");
  const [pages, setPages] = useState(0);
  const count = useCallback((n: number) => setPages(n), []);
  const label = "text-sm font-semibold text-navy";
  return (
    <>
      <style>{"@page { margin: 0.5in; }"}</style>
      <div className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-3 sm:px-6 print:hidden" data-testid="print-choices">
        <div className="mx-auto flex max-w-5xl flex-wrap items-end gap-x-6 gap-y-3">
          {choices.length > 1 && (
            <div>
              <p className={label}>What to print</p>
              <nav aria-label="What to print" className="segments mt-1 max-[360px]:[&>*]:px-2" data-way="same">
                {choices.map((c) => (
                  <Link key={c.label} href={c.href} replace className="segment" aria-current={c.here ? "page" : undefined}>
                    {c.label}
                  </Link>
                ))}
              </nav>
            </div>
          )}
          <div>
            <p className={label}>Ink</p>
            <div role="group" aria-label="Ink" className="segments mt-1 max-[360px]:[&>*]:px-2">
              {(["bw", "color"] as const).map((x) => (
                <button key={x} type="button" className="segment" aria-pressed={ink === x} onClick={() => setInk(x)}>
                  {x === "bw" ? "Black and white" : "Color"}
                </button>
              ))}
            </div>
          </div>
          <div className="ml-auto flex items-center gap-3 max-sm:ml-0">
            {pages > 0 && (
              <span className="text-sm text-slate-700" data-testid="print-pages">
                {pages === 1 ? "1 page" : `${pages} pages`}
              </span>
            )}
            <PrintNow label="Print or save as PDF" />
          </div>
        </div>
        <OverPage />
      </div>
      <main className="bg-slate-200 px-3 py-6 text-black sm:px-6 print:bg-white print:p-0">
        <h1 className="sr-only">
          {title}: {choices.find((c) => c.here)?.label}
        </h1>
        <div className={`mx-auto max-w-[816px] print:max-w-none ink-${ink}`} data-testid="paper">
          <PaperPages onPages={count} look={look}>
            {/* Black and white's bold words and boxes take other room: slides are measured again. */}
            <Fragment key={ink}>{children}</Fragment>
          </PaperPages>
        </div>
      </main>
    </>
  );
}
