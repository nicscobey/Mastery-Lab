"use client";

import { useState } from "react";
import type { Bench } from "@/lib/labs/guided/engine";
import { SCREEN_H, SCREEN_W, type ScreenTable } from "../shell/monitor";
import type { NotebookTab, Rows, Word } from "./kit";

// The lab notebook (right edge, as in every lab) and the room's computer.
// It fills itself in from what the student has done, and only once they have.

export const seen = <T extends { after: string }>(b: Bench<unknown>, list: readonly T[]) => list.filter((x) => !x.after || b.done.includes(x.after));

/** The computer's picture of the newest table: its last rows, a column each: three, or as many as fit across. */
export function screenTable({ title, table }: { title: string; table: Rows }): ScreenTable {
  const width = (r: string[]) => Math.max(...r.map((t) => t.length));
  let rows = table.rows.slice(-3);
  while (rows.length > 1 && rows.reduce((sum, r) => sum + width(r), 0) > 60) rows = rows.slice(1);
  const columns = rows.length ? rows : [table.head.map(() => "")];
  return { title, corner: table.head[0], columns: columns.map((r) => r[0]), rows: table.head.slice(1).map((label, i) => ({ label, values: columns.map((r) => r[i + 1] ?? ""), strong: i === table.head.length - 2 })) };
}

export function Table({ of, empty, testId }: { of: Rows; empty: string; testId: string }) {
  if (!of.rows.length) return <p className="text-sm text-slate-600">{empty}</p>;
  const cell = "border border-slate-300 px-2 py-1.5 max-sm:px-1";
  return (
    <table className="w-full border-collapse text-sm" data-testid={testId}>
      <thead>
        <tr>
          {of.head.map((h) => (
            <th key={h} className={`${cell} bg-slate-100 text-left text-xs font-semibold`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {of.rows.map((r) => (
          <tr key={r.join()}>
            {r.map((v, i) => (
              <td key={i} className={`${cell} ${i === 0 ? "bg-slate-50 font-semibold" : ""}`}>
                {v}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Words({ bench, words }: { bench: Bench<unknown>; words: readonly Word[] }) {
  return (
    <dl className="space-y-2 text-sm">
      {seen(bench, words).map((w) => (
        <div key={w.word}>
          <dt className="inline font-semibold text-slate-900">{w.word}: </dt>
          <dd className="inline text-slate-700">{w.means}</dd>
        </div>
      ))}
    </dl>
  );
}

export function GuidedNotebook<S>({ bench, tabs, first, onClose }: { bench: Bench<S>; tabs: readonly NotebookTab<S>[]; first: string; onClose: () => void }) {
  const [tab, setTab] = useState(first);
  return (
    <aside
      className="absolute top-16 right-3 bottom-3 z-40 flex w-[29rem] max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-xl bg-white shadow-2xl max-sm:inset-x-0 max-sm:top-14 max-sm:bottom-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-none"
      aria-label="Lab notebook"
      data-lab-panel
      data-testid="notebook"
    >
      <div className="flex items-center gap-1 border-b border-slate-200 px-3 pt-3" role="tablist">
        {tabs.map(({ id, name }) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`rounded-t-lg px-3 py-1.5 text-sm font-medium max-sm:px-2 ${tab === id ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:text-slate-900"}`} onClick={() => setTab(id)} data-testid={`notebook-tab-${id}`}>
            {name}
          </button>
        ))}
        <span className="flex-1" />
        <button type="button" className="px-2 py-1 text-sm text-slate-600 underline" onClick={onClose} data-testid="notebook-close">
          Close <span className="text-xs opacity-70">N</span>
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">{tabs.find((t) => t.id === tab)?.page(bench)}</div>
    </aside>
  );
}

/** The room's computer, up close: the newest table. */
export function ComputerPage({ title, table, empty }: { title: string; table: Rows; empty: string }) {
  return (
    <div style={{ width: SCREEN_W, height: SCREEN_H }} className="flex flex-col overflow-hidden rounded-[3px] bg-white font-sans text-slate-900 select-none" data-testid="results-screen">
      <p className="bg-brand-600 px-5 py-2.5 text-lg font-semibold tracking-wide text-white">{title}</p>
      <div className="flex-1 overflow-hidden px-5 pt-4">
        <Table of={{ ...table, rows: table.rows.slice(-8) }} empty={empty} testId="screen-table" />
      </div>
    </div>
  );
}
