"use client";

import { useId, useRef, useState } from "react";
import { ClickFields } from "@/app/ui/click-areas-fields";
import { inputClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { PartialPoints } from "@/app/ui/partial-points";
import type { PictureActions } from "@/app/ui/picture-text-field";
import { NO_FORM } from "@/lib/choices-answer";
import { LIMITS, type ClickSpec, type MatchSpec, type OrderSpec, type PlacedSpec, type PlacedType, type SortSpec } from "@/lib/placed-answers";

// Matching, put in order, sort into groups and click the picture, in the
// question editor (docs/review/question-types.md, part 7). The form gets the
// settings as JSON in "spec"; lib/placed-answers.ts checks them.

export function PlacedAnswerFields({ type, initial, partPoints, pictures, onPicture }: {
  type: PlacedType;
  initial: PlacedSpec | null;
  partPoints: boolean;
  pictures: PictureActions;
  /** Click the picture: which picture it is now, for the question to save with it. */
  onPicture: (id: string | null) => void;
}) {
  if (type === "match") return <MatchFields initial={initial && "answers" in initial ? initial : null} partPoints={partPoints} />;
  if (type === "order") return <OrderFields initial={initial && "top" in initial ? initial : null} partPoints={partPoints} />;
  if (type === "sort") return <SortFields initial={initial && "groups" in initial ? initial : null} partPoints={partPoints} />;
  return <ClickFields initial={initial && "areas" in initial ? (initial as ClickSpec) : null} pictures={pictures} onPicture={onPicture} />;
}

const PARTS = {
  match: { on: "Each right match earns its share: 2 of 3 right on a 3 point question earns 2 points.", off: "Every match must be right to earn the points." },
  order: { on: "Each step in its right place earns its share: 1 of 3 right on a 3 point question earns 1 point.", off: "Every step must be in its right place to earn the points." },
  sort: { on: "Each item in its right group earns its share: 4 of 5 right on a 5 point question earns 4 points.", off: "Every item must be in its right group to earn the points." },
};

/** Rows of words with keys of their own, so removing one keeps what's typed in the others. */
type Row = { key: number; text: string };
function useRows(start: string[]) {
  const last = useRef(start.length);
  const [rows, setRows] = useState<Row[]>(() => start.map((text, key) => ({ key, text })));
  return {
    rows,
    words: rows.map((r) => r.text),
    set: (key: number, text: string) => setRows((all) => all.map((r) => (r.key === key ? { ...r, text } : r))),
    add: () => setRows((all) => [...all, { key: (last.current += 1), text: "" }]),
    remove: (key: number) => setRows((all) => all.filter((r) => r.key !== key)),
    move: (from: number, to: number) =>
      setRows((all) => {
        if (to < 0 || to >= all.length) return all;
        const next = [...all];
        next.splice(to, 0, ...next.splice(from, 1));
        return next;
      }),
  };
}

function Remove({ label, onClick, disabled = false }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="flex size-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30">
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M4 4l8 8M12 4l-8 8" />
      </svg>
    </button>
  );
}

const Words = ({ label, value, onChange, className = "" }: { label: string; value: string; onChange: (v: string) => void; className?: string }) => (
  <input aria-label={label} form={NO_FORM} value={value} maxLength={LIMITS.word} onChange={(e) => onChange(e.target.value)} className={`${inputClass} !mt-0 min-w-0 flex-1 ${className}`} />
);

const TIP = "For subscripts and charges, paste them as they are: H₂O, Na⁺.";

function MatchFields({ initial, partPoints }: { initial: MatchSpec | null; partPoints: boolean }) {
  const [pairs, setPairs] = useState(() => (initial ? initial.items.map((item, i) => ({ key: i, item, answer: initial.answers[i] })) : [0, 1, 2].map((key) => ({ key, item: "", answer: "" }))));
  const last = useRef(pairs.length);
  const extra = useRows(initial?.extra ?? []);
  const set = (key: number, change: { item?: string; answer?: string }) => setPairs((all) => all.map((p) => (p.key === key ? { ...p, ...change } : p)));
  return (
    <div className="space-y-5" data-testid="match-fields">
      <input type="hidden" name="spec" value={JSON.stringify({ items: pairs.map((p) => p.item), answers: pairs.map((p) => p.answer), extra: extra.words })} />
      <div>
        <div className="mb-1.5 grid grid-cols-[minmax(0,1fr)_1rem_minmax(0,1fr)_2.25rem] gap-2 text-sm font-medium text-slate-700">
          <span>Item</span>
          <span />
          <span>Its match</span>
        </div>
        <ul className="space-y-2">
          {pairs.map((p, i) => (
            <li key={p.key} className="grid grid-cols-[minmax(0,1fr)_1rem_minmax(0,1fr)_2.25rem] items-center gap-2" data-testid="match-pair">
              <Words label={`Item ${i + 1}`} value={p.item} onChange={(item) => set(p.key, { item })} />
              <span aria-hidden="true" className="text-center text-slate-500">
                =
              </span>
              <Words label={`Match for item ${i + 1}`} value={p.answer} onChange={(answer) => set(p.key, { answer })} />
              <Remove label={`Remove pair ${i + 1}`} disabled={pairs.length <= 2} onClick={() => setPairs((all) => all.filter((x) => x.key !== p.key))} />
            </li>
          ))}
        </ul>
        <button type="button" className={`${secondaryButtonClass} mt-3`} disabled={pairs.length >= LIMITS.match} onClick={() => setPairs((all) => [...all, { key: (last.current += 1), item: "", answer: "" }])}>
          Add a pair
        </button>
        <p className="mt-2 text-sm text-slate-500">Two items can have the same match. {TIP}</p>
      </div>
      <fieldset>
        <legend className="text-sm font-medium text-slate-700">
          Extra wrong answers <span className="font-normal">(optional)</span>
        </legend>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {extra.rows.map((r, i) => (
            <span key={r.key} className="flex w-64 max-w-full items-center gap-1">
              <Words label={`Extra wrong answer ${i + 1}`} value={r.text} onChange={(v) => extra.set(r.key, v)} />
              <Remove label={`Remove extra wrong answer ${i + 1}`} onClick={() => extra.remove(r.key)} />
            </span>
          ))}
          <button type="button" className={secondaryButtonClass} disabled={extra.rows.length >= LIMITS.extra} onClick={extra.add}>
            {extra.rows.length ? "Add another" : "Add a wrong answer"}
          </button>
        </div>
      </fieldset>
      <PartialPoints initial={partPoints} {...PARTS.match} />
    </div>
  );
}

function OrderFields({ initial, partPoints }: { initial: OrderSpec | null; partPoints: boolean }) {
  const id = useId();
  const steps = useRows(initial?.items ?? ["", "", ""]);
  const [top, setTop] = useState(initial ? (initial.top ?? "") : "First");
  const [bottom, setBottom] = useState(initial ? (initial.bottom ?? "") : "Last");
  const arrow = (i: number, d: -1 | 1) => (
    <button
      type="button"
      aria-label={`Move step ${i + 1} ${d < 0 ? "up" : "down"}`}
      disabled={i + d < 0 || i + d >= steps.rows.length}
      onClick={() => steps.move(i, i + d)}
      className="flex size-9 shrink-0 items-center justify-center rounded-lg text-navy hover:bg-slate-100 disabled:opacity-30"
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={d < 0 ? "M4 10l4-4 4 4" : "M4 6l4 4 4-4"} />
      </svg>
    </button>
  );
  return (
    <div className="space-y-5" data-testid="order-fields">
      <input type="hidden" name="spec" value={JSON.stringify({ items: steps.words, top, bottom })} />
      <fieldset>
        <legend className="text-sm font-medium text-slate-700">Steps, in the right order</legend>
        <p className="mt-0.5 text-sm text-slate-500">Students get them mixed up. {TIP}</p>
        <ol className="mt-2 space-y-2">
          {steps.rows.map((r, i) => (
            <li key={r.key} className="flex items-center gap-1.5" data-testid="order-row">
              <span className="w-6 shrink-0 text-center font-bold text-navy">{i + 1}</span>
              <Words label={`Step ${i + 1}`} value={r.text} onChange={(v) => steps.set(r.key, v)} />
              {arrow(i, -1)}
              {arrow(i, 1)}
              <Remove label={`Remove step ${i + 1}`} disabled={steps.rows.length <= 2} onClick={() => steps.remove(r.key)} />
            </li>
          ))}
        </ol>
        <button type="button" className={`${secondaryButtonClass} mt-3`} disabled={steps.rows.length >= LIMITS.order} onClick={steps.add}>
          Add a step
        </button>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        {([["top", "Label at the top", top, setTop], ["bottom", "Label at the bottom", bottom, setBottom]] as const).map(([k, label, value, set]) => (
          <div key={k}>
            <label htmlFor={`${id}-${k}`} className="block text-sm font-medium text-slate-700">
              {label} <span className="font-normal">(optional)</span>
            </label>
            <input id={`${id}-${k}`} form={NO_FORM} value={value} maxLength={LIMITS.end} onChange={(e) => set(e.target.value)} className={inputClass} />
          </div>
        ))}
      </div>
      <PartialPoints initial={partPoints} {...PARTS.order} />
    </div>
  );
}

type Group = { key: number; name: string; items: Row[] };

function SortFields({ initial, partPoints }: { initial: SortSpec | null; partPoints: boolean }) {
  const last = useRef(1000);
  const [groups, setGroups] = useState<Group[]>(() =>
    (initial?.groups ?? [{ name: "", items: ["", ""] }, { name: "", items: ["", ""] }]).map((g, n) => ({ key: n, name: g.name, items: g.items.map((text, i) => ({ key: n * 100 + i, text })) })),
  );
  const extra = useRows(initial?.extra ?? []);
  const change = (key: number, to: (g: Group) => Group) => setGroups((all) => all.map((g) => (g.key === key ? to(g) : g)));
  return (
    <div className="space-y-5" data-testid="sort-fields">
      <input type="hidden" name="spec" value={JSON.stringify({ groups: groups.map((g) => ({ name: g.name, items: g.items.map((i) => i.text) })), extra: extra.words })} />
      <fieldset>
        <legend className="text-sm font-medium text-slate-700">Groups, with the items that belong in each</legend>
        <p className="mt-0.5 text-sm text-slate-500">Students get the items mixed up. {TIP}</p>
        <div className="mt-2 grid gap-4 md:grid-cols-2">
          {groups.map((g, n) => (
            <div key={g.key} role="group" aria-label={`Group ${n + 1}`} className="space-y-2 rounded-lg border border-slate-300 p-3" data-testid="sort-group-fields">
              <div className="flex items-center gap-1.5">
                <input
                  aria-label={`Name of group ${n + 1}`}
                  placeholder="Name this group"
                  form={NO_FORM}
                  value={g.name}
                  maxLength={LIMITS.word}
                  onChange={(e) => change(g.key, (x) => ({ ...x, name: e.target.value }))}
                  className={`${inputClass} !mt-0 min-w-0 flex-1 font-semibold placeholder:font-normal`}
                />
                <Remove label={`Remove group ${n + 1}`} disabled={groups.length <= 2} onClick={() => setGroups((all) => all.filter((x) => x.key !== g.key))} />
              </div>
              <ul className="space-y-2">
                {g.items.map((item, i) => (
                  <li key={item.key} className="flex items-center gap-1.5">
                    <Words label={`Item ${i + 1} in group ${n + 1}`} value={item.text} onChange={(text) => change(g.key, (x) => ({ ...x, items: x.items.map((r) => (r.key === item.key ? { ...r, text } : r)) }))} />
                    <Remove label={`Remove item ${i + 1} from group ${n + 1}`} onClick={() => change(g.key, (x) => ({ ...x, items: x.items.filter((r) => r.key !== item.key) }))} />
                  </li>
                ))}
              </ul>
              <button type="button" className={secondaryButtonClass} onClick={() => change(g.key, (x) => ({ ...x, items: [...x.items, { key: (last.current += 1), text: "" }] }))}>
                Add an item
              </button>
            </div>
          ))}
        </div>
        <button type="button" className={`${secondaryButtonClass} mt-3`} disabled={groups.length >= LIMITS.groups} onClick={() => setGroups((all) => [...all, { key: (last.current += 1), name: "", items: [{ key: (last.current += 1), text: "" }] }])}>
          Add a group
        </button>
      </fieldset>
      <fieldset>
        <legend className="text-sm font-medium text-slate-700">
          Items that fit no group <span className="font-normal">(optional)</span>
        </legend>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {extra.rows.map((r, i) => (
            <span key={r.key} className="flex w-64 max-w-full items-center gap-1">
              <Words label={`Item ${i + 1} that fits no group`} value={r.text} onChange={(v) => extra.set(r.key, v)} />
              <Remove label={`Remove item ${i + 1} that fits no group`} onClick={() => extra.remove(r.key)} />
            </span>
          ))}
          <button type="button" className={secondaryButtonClass} disabled={extra.rows.length >= LIMITS.extra} onClick={extra.add}>
            {extra.rows.length ? "Add another" : "Add an item"}
          </button>
        </div>
        {extra.rows.length > 0 && <p className="mt-2 text-sm text-slate-500">Students are told some items may not fit, and leave those out.</p>}
      </fieldset>
      <PartialPoints initial={partPoints} {...PARTS.sort} />
    </div>
  );
}
