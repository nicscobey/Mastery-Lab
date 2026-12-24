"use client";

import { useId, useState } from "react";
import { Segments } from "@/app/ui/rubric/editor";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { CloseIcon } from "@/app/ui/pop-up";
import { fromDraft, kitDesc, KITS, LEVEL_SETS, levelNames, MAX_LEVELS, MAX_ROWS, newRowId, pointsWord, readSpan, rowsWord, spreadText, type Kit, type KitName, type LevelSet, type Rubric, type RubricStart } from "@/lib/rubric";

// A new rubric (docs/rubrics-design.md): name the rows and the levels fill in.
// What's changed by hand stays as it is.

type Row = { id: number; title: string; points: string; desc?: readonly string[]; /** Its own number of levels. */ n: number | null; names: Record<number, string>; pts: Record<number, string> };
const load = (kit: Kit): Row[] => kit.rows.map((r) => ({ id: newRowId(), title: r.title, points: String(r.points), desc: r.desc, n: null, names: {}, pts: {} }));
export type NewRubric = ReturnType<typeof useNewRubric>;

export function useNewRubric(initial: RubricStart) {
  const [kit, setKit] = useState<KitName>("blank");
  const [name, setName] = useState("");
  const [rows, setRows] = useState<Row[]>(() => load(KITS.blank));
  const [start, setStart] = useState(initial);
  const [keep, setKeep] = useState(false);
  const levelsOf = (r: Row) => {
    const n = r.n ?? start.levels;
    const names = levelNames(start.names, n);
    const points = spreadText(readSpan(r.points)?.max ?? 0, n, start.range);
    return points.map((p, i) => ({ name: r.names[i] ?? names[i], points: r.pts[i] ?? p, desc: kitDesc(r.desc, i, n) }));
  };
  /** The rubric, or what to fix first. Rows left empty are left out. */
  const make = () => {
    const used = rows.filter((r) => r.title.trim());
    return fromDraft({
      name,
      scoring: "points",
      order: "high",
      range: start.range,
      rows: used.map((r) => ({ id: r.id, title: r.title, desc: "", kind: "levels", points: r.points, levels: levelsOf(r) })),
    });
  };
  return { kit, setKit, name, setName, rows, setRows, start, setStart, keep, setKeep, levelsOf, make };
}

export function NewRubricFields({ form, showName = true, narrow = false }: { form: NewRubric; showName?: boolean; narrow?: boolean }) {
  const { kit, name, rows, setRows, start, setStart, levelsOf } = form;
  const id = useId();
  const change = (row: number, next: Partial<Row>) => setRows(rows.map((r) => (r.id === row ? { ...r, ...next } : r)));
  const total = rows.reduce((n, r) => n + (r.title.trim() ? Math.max(0, ...levelsOf(r).map((l) => readSpan(l.points)?.max ?? 0)) : 0), 0);
  const written = KITS[kit].rows.some((r) => "desc" in r && r.desc);
  const wide = narrow ? "" : "lg:flex-nowrap";
  return (
    <div className="space-y-4" data-testid="new-rubric">
      {showName && (
        <div>
          <label htmlFor={`${id}-name`} className="block text-sm font-semibold text-slate-900">
            Rubric name
          </label>
          <input id={`${id}-name`} value={name} onChange={(e) => form.setName(e.target.value)} maxLength={200} placeholder="Lab report" className="box-input mt-1.5 block w-full max-w-md px-3" />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <p className="font-semibold">Start from</p>
        <Segments
          label="Start from"
          value={kit}
          choices={(Object.keys(KITS) as KitName[]).map((k) => [k, KITS[k].label])}
          onChange={(k) => {
            // A name typed by hand stays.
            if (!name.trim() || name === KITS[kit].name) form.setName(KITS[k].name);
            form.setKit(k);
            setRows(load(KITS[k]));
          }}
        />
      </div>
      <section className="panel flex flex-wrap items-end gap-x-8 gap-y-3 px-4 py-3" aria-label="All rows">
        <div>
          <p className="text-sm font-semibold text-slate-900">Usual number of levels</p>
          <div className="mt-1.5">
            <Segments
              label="Usual number of levels"
              value={String(start.levels) as "2"}
              choices={[["2", "2"], ["3", "3"], ["4", "4"], ["5", "5"]] as ["2", string][]}
              onChange={(v) => {
                setStart({ ...start, levels: Number(v) as RubricStart["levels"] });
                setRows(rows.map((r) => (r.n ? r : { ...r, names: {}, pts: {} })));
              }}
            />
          </div>
        </div>
        <div>
          <label htmlFor={`${id}-set`} className="block text-sm font-semibold text-slate-900">
            Level names
          </label>
          <select id={`${id}-set`} value={start.names} onChange={(e) => setStart({ ...start, names: e.target.value as LevelSet })} className="box-input mt-1.5 w-52 px-2">
            {(Object.keys(LEVEL_SETS) as LevelSet[]).map((s) => (
              <option key={s} value={s}>
                {LEVEL_SETS[s].label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <p className="text-sm font-semibold text-slate-900">Points in each level</p>
          <div className="mt-1.5">
            <Segments label="Points in each level" value={start.range ? "range" : "one"} choices={[["one", "One score"], ["range", "A range"]]} onChange={(v) => setStart({ ...start, range: v === "range" })} />
          </div>
        </div>
        <label className="flex min-h-9 items-center gap-3 text-sm">
          <input type="checkbox" checked={form.keep} onChange={(e) => form.setKeep(e.target.checked)} />
          <span className="font-medium">Start my next rubric this way</span>
        </label>
      </section>
      <section className="panel overflow-hidden" aria-label="Rows">
        <header className="bar flex flex-wrap items-center justify-between gap-3 px-4 py-2">
          <h2 className="text-lg font-bold" data-testid="new-rubric-total">
            {pointsWord(total)} <span className="text-sm font-medium">· {rowsWord(rows.filter((r) => r.title.trim()).length)}</span>
          </h2>
          <p className="text-sm">Levels fill in for you. Each row can have its own.</p>
        </header>
        <ol className="divide-y divide-slate-200">
          {rows.map((r, i) => {
            const who = r.title.trim() || `Row ${i + 1}`;
            const n = r.n ?? start.levels;
            const setN = (v: number) => change(r.id, { n: v, names: {}, pts: {} });
            return (
              <li key={r.id} className={`flex flex-wrap items-start gap-3 px-4 py-3 ${wide}`} data-testid="new-rubric-row">
                <label className="min-w-0 flex-[1_1_12rem] text-sm text-slate-600 lg:max-w-56">
                  What you’re scoring
                  <input value={r.title} onChange={(e) => change(r.id, { title: e.target.value })} maxLength={200} aria-label={`Row ${i + 1} name`} className="box-input mt-1 block w-full px-2 font-semibold text-slate-900" />
                </label>
                <label className="shrink-0 text-sm text-slate-600">
                  Points
                  <input value={r.points} onChange={(e) => change(r.id, { points: e.target.value, pts: {} })} inputMode="decimal" aria-label={`${who} points`} className="box-input mt-1 block w-16 px-2 text-slate-900 tabular-nums" />
                </label>
                <div className="shrink-0 text-sm text-slate-600">
                  Levels
                  <div className="mt-1 flex w-28 items-center justify-between rounded-lg border border-box bg-white" role="group" aria-label={`Levels in ${who}`}>
                    <button type="button" className="icon-button text-xl text-navy" aria-label={`One less level in ${who}`} disabled={n <= 2} onClick={() => setN(n - 1)}>
                      −
                    </button>
                    <span className="font-semibold text-slate-900 tabular-nums" role="status">
                      {n}
                    </span>
                    <button type="button" className="icon-button text-xl text-navy" aria-label={`One more level in ${who}`} disabled={n >= MAX_LEVELS} onClick={() => setN(n + 1)}>
                      +
                    </button>
                  </div>
                </div>
                <div className={`flex min-w-0 flex-wrap gap-2 pt-6 ${narrow ? "order-last basis-full pt-0" : "flex-[1_1_100%] max-lg:order-last max-lg:pt-0 lg:flex-1"}`}>
                  {levelsOf(r).map((l, j) => (
                    <div key={j} className="min-w-0 flex-[1_1_104px]">
                      <input value={l.name} onChange={(e) => change(r.id, { names: { ...r.names, [j]: e.target.value } })} maxLength={60} aria-label={`${who}, level ${j + 1} name`} placeholder="Name" className="box-input block w-full px-2 font-semibold" />
                      <label className="mt-1.5 flex items-center gap-1.5 text-sm text-slate-600">
                        <input value={l.points} onChange={(e) => change(r.id, { pts: { ...r.pts, [j]: e.target.value } })} aria-label={`${who}, level ${j + 1} points`} className="box-input w-16 px-2 tabular-nums" />
                        pts
                      </label>
                      {l.desc && <p className="mt-1.5 text-sm text-slate-700">{l.desc}</p>}
                    </div>
                  ))}
                </div>
                <button type="button" className="icon-button mt-6 shrink-0 text-slate-600" aria-label={`Delete ${who}`} disabled={rows.length === 1} onClick={() => setRows(rows.filter((x) => x.id !== r.id))}>
                  <CloseIcon className="size-4" />
                </button>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap items-center gap-4 border-t border-itemline px-4 py-3">
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={rows.length >= MAX_ROWS}
            onClick={(e) => {
              const box = e.currentTarget.closest("section");
              setRows([...rows, { id: newRowId(), title: "", points: "4", n: null, names: {}, pts: {} }]);
              setTimeout(() => box?.querySelector<HTMLInputElement>("ol > li:last-child input")?.focus(), 0);
            }}
          >
            + Add a row
          </button>
          <p className="text-sm text-slate-700">{written ? "The descriptions are already written. You can change any of them next." : "You can describe what each level looks like next, or skip it."}</p>
        </div>
      </section>
    </div>
  );
}

/** What to say when nothing can be made yet. */
export function newRubricProblem(made: { rubric?: Rubric; problem?: string }): string | null {
  if (made.rubric) return null;
  return made.problem === "Add a row." ? "Give at least one row a name." : (made.problem ?? null);
}
