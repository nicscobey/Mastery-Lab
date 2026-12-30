"use client";

import type { ReactNode } from "react";

// Picking what goes along: a check always means "will be added", and every row
// says so in words, not by its color alone (docs/library-design.md §4).

const words = (on: boolean) => (on ? "Will be added" : "Won’t be added");

export const itemsText = (n: number) => (n === 1 ? "1 item" : `${n} items`);

/** The heading over a list of them, with a count that follows the checks. */
export function WhatToAddHeading({ id, title = "What to add", on, of }: { id?: string; title?: string; on: number; of: number }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
      <h3 id={id} className="font-bold text-navy">
        {title}
      </h3>
      <p role="status" className="text-sm font-semibold text-slate-900" data-testid="what-to-add-count">
        {on} of {itemsText(of)} will be added
      </p>
      <p className="basis-full text-sm text-slate-600">Checked items will be added. Unchecked items are left out.</p>
    </div>
  );
}

/** One thing to add or leave out. `onChange` left out: it always goes. `already`: it's there, so it can't go again. `says`: another pair of words for checked and not (a bone list's names). `small`: one of many. */
export function WhatToAddRow({ name, about, on, onChange, already, says, small = false }: { name: ReactNode; about?: string; on: boolean; onChange?: (on: boolean) => void; already?: string; says?: [on: string, off: string]; small?: boolean }) {
  const goes = on && !already;
  return (
    <label className={`flex items-start gap-3 ${small ? "min-h-9 py-1" : "py-2.5"}`} data-testid="what-to-add-row" data-on={goes}>
      <input type="checkbox" checked={goes} disabled={!onChange || Boolean(already)} onChange={(e) => onChange?.(e.target.checked)} className="mt-0.5 size-5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className={goes ? "font-semibold text-navy" : "text-slate-600"}>{name}</span>
          <span className={`text-sm ${goes ? "font-semibold text-slate-900" : "text-slate-600"}`}>{already ?? (says ? says[on ? 0 : 1] : words(on))}</span>
        </span>
        {about && <span className="block text-sm text-slate-600">{about}</span>}
      </span>
    </label>
  );
}

/** The same in a tight spot: beside a button, with no room for more than its name. */
export function WhatToAddChip({ name, on, onChange }: { name: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="size-5 shrink-0" />
      <span>
        <span className={on ? "font-semibold text-navy" : "text-slate-600"}>{name}</span>
        <span className={`block ${on ? "text-slate-900" : "text-slate-600"}`}>{words(on)}</span>
      </span>
    </label>
  );
}
