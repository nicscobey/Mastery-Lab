"use client";

import { useState } from "react";
import { Card } from "@/app/ui/card";
import { inputClass } from "@/app/ui/form-styles";
import { countOf, type ImportItem } from "@/lib/canvas-course/report";
import { isTableUnit, itemKey, layoutOf, startsOf, tableChanges, tableUnitId, type Layout, type TablePlan } from "@/lib/canvas-course/table-choice";
import type { ImportChoice } from "@/lib/course-import-actions";

// U6 (docs/units-page-design.md §5): the review step's home-page table. The
// teacher picks what the table becomes, where units start, and whether its
// dates move to this school year. Every change is a set of item choices,
// worked out the same way the plan made the defaults.

type Change = (choices: ImportChoice[], typing?: boolean) => void;

const LAYOUTS: { value: Layout; label: string; help: string }[] = [
  { value: "units", label: "Turn it into units (recommended)", help: "Each row becomes a dated heading, with its words and the things it links to under it." },
  { value: "page", label: "Keep it as a page", help: "The page comes over as it is, pinned to the top of the class page." },
  { value: "both", label: "Both", help: "Units from the rows, and the page too." },
];

const asArrangeable = (items: ImportItem[]) => items.map((i) => ({ kind: i.kind, sourceId: i.sourceId, include: i.include, unitSourceId: i.unitSourceId, note: i.note }));

/** The item choices that take the items to a layout and its unit starts. */
export function choicesFor(items: ImportItem[], plan: TablePlan, layout: Layout, starts: Set<number>): ImportChoice[] {
  const changes = tableChanges(asArrangeable(items), plan, layout, starts);
  const groups = new Map<string, ImportChoice>();
  for (const i of items) {
    const c = changes.get(itemKey(i.kind, i.sourceId));
    if (!c) continue;
    const set: ImportChoice["set"] = {};
    if (c.include !== i.include) set.include = c.include;
    // A unit has no unit of its own.
    if (i.kind !== "unit" && c.unitSourceId !== i.unitSourceId) set.unit_source_id = c.unitSourceId;
    if (Object.keys(set).length === 0) continue;
    const key = JSON.stringify(set);
    const g = groups.get(key) ?? { ids: [], set };
    g.ids.push(i.id);
    groups.set(key, g);
  }
  return [...groups.values()];
}

const DAY = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const dayText = (iso: string, shift = 0) => DAY.format(new Date(Date.parse(`${iso}T00:00:00Z`) + shift * 86_400_000));

export function TableChoice({
  items,
  plan,
  change,
  dateShift,
  suggestedShift,
  schoolYear,
  onDateShift,
}: {
  items: ImportItem[];
  plan: TablePlan;
  change: Change;
  /** Days the dates move by now; what the import suggests; the year they were read in. */
  dateShift: number;
  suggestedShift: number;
  schoolYear: number;
  onDateShift: (days: number) => void;
}) {
  const layout = layoutOf(asArrangeable(items), plan);
  const unitById = new Map(items.filter((i) => i.kind === "unit" && isTableUnit(i.sourceId)).map((i) => [i.sourceId, i]));
  const starts = layout === "page" ? startsOf(plan) : startsOf(plan, plan.rows.filter((r) => unitById.get(tableUnitId(plan.page, r.n))?.include).map((r) => r.n));
  const [open, setOpen] = useState(false);
  const dated = plan.rows.find((r) => r.startsOn);
  const flagged = plan.rows.reduce((n, r) => n + r.flagged, 0);
  const unitCount = layout === "page" ? 0 : starts.size;

  const choose = (next: Layout, nextStarts = starts) => change(choicesFor(items, plan, next, nextStarts));

  return (
    <Card title="Your home page is a table" description={`${countOf(plan.rows.length, "row")} link to things in this course.`}>
      <div className="space-y-4 px-5 py-4 text-sm text-slate-700" data-testid="import-table">
        <fieldset>
          <legend className="font-medium text-slate-900">What should it become?</legend>
          <div className="mt-2 space-y-2">
            {LAYOUTS.map((l) => (
              <label key={l.value} className="flex items-start gap-3">
                <input
                  type="radio"
                  name="table-layout"
                  value={l.value}
                  checked={layout === l.value}
                  onChange={() => choose(l.value)}
                  className="mt-0.5 size-4 shrink-0 accent-brand-600"
                />
                <span>
                  <span className="font-medium text-slate-900">{l.label}</span>
                  <span className="block text-xs text-slate-500">{l.help}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {(plan.other || plan.unused > 0 || plan.notUnderstood > 0 || plan.files > 0) && layout === "units" && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
            The page has more than the rows the units can hold
            {plan.unused > 0 ? ` (${countOf(plan.unused, "table")} that ${plan.unused === 1 ? "links" : "link"} to nothing here)` : ""}. Choose Both to keep it as a
            page too.
          </p>
        )}

        {layout !== "page" && dated && suggestedShift !== 0 && (
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              data-testid="import-move-dates"
              checked={dateShift !== 0}
              onChange={(e) => onDateShift(e.target.checked ? suggestedShift : 0)}
              className="mt-0.5 size-4 shrink-0 accent-brand-600"
            />
            <span>
              Move the dates to this school year
              <span className="block text-xs text-slate-500">
                They&rsquo;re from {schoolYear}–{String((schoolYear + 1) % 100).padStart(2, "0")}. They move {Math.round(Math.abs(suggestedShift) / 7)} weeks, so a Monday
                stays a Monday: {dayText(dated.startsOn!)} becomes {dayText(dated.startsOn!, suggestedShift)}.
              </span>
            </span>
          </label>
        )}

        {layout !== "page" && (
          <div>
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              className="font-medium text-brand-700 underline-offset-2 hover:text-brand-800 hover:underline"
            >
              {open ? "Hide the rows" : `See the rows: ${countOf(unitCount, "unit")}, ${countOf(plan.rows.length, "row")}`}
            </button>
            {flagged > 0 && <p className="mt-1 text-xs text-amber-800">{countOf(flagged, "link")} go to Google Docs or similar. Check students can open them without Canvas.</p>}
            {open && (
              <ol className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200" data-testid="import-table-rows">
                {plan.rows.map((r, k) => {
                  const unit = unitById.get(tableUnitId(plan.page, r.n));
                  const starting = starts.has(r.n);
                  return (
                    <li key={r.n} className="px-3 py-2.5" data-testid="import-table-row">
                      {starting && unit && (
                        <UnitName unit={unit} change={change} />
                      )}
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <p className="min-w-0">
                          {r.boundary ? (
                            <span className="text-slate-500">A row naming a unit: {r.boundary}</span>
                          ) : (
                            <>
                              {r.startsOn && (
                                <span className="mr-2 text-slate-500">
                                  {dayText(r.startsOn, dateShift)}
                                  {r.endsOn && ` – ${dayText(r.endsOn, dateShift)}`}
                                </span>
                              )}
                              <span className="font-medium text-slate-900">{r.title}</span>
                              {(r.items.length > 0 || r.links > 0) && (
                                <span className="text-slate-500">
                                  {" "}
                                  · {[r.items.length && countOf(r.items.length, "item"), r.links && countOf(r.links, "link")].filter(Boolean).join(", ")}
                                </span>
                              )}
                            </>
                          )}
                        </p>
                        {k > 0 && (
                          <label className="flex items-center gap-2 text-xs text-slate-600">
                            <input
                              type="checkbox"
                              checked={starting}
                              onChange={(e) => {
                                const next = new Set(starts);
                                if (e.target.checked) next.add(r.n);
                                else next.delete(r.n);
                                choose(layout, next);
                              }}
                              className="size-4 accent-brand-600"
                            />
                            Start a new unit here
                          </label>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

function UnitName({ unit, change }: { unit: ImportItem; change: Change }) {
  const [text, setText] = useState(unit.title);
  const [known, setKnown] = useState(unit.title);
  if (known !== unit.title) {
    setKnown(unit.title);
    setText(unit.title);
  }
  return (
    <label className="mb-2 block max-w-md text-xs font-medium text-slate-700">
      Unit name
      <input
        className={inputClass}
        value={text}
        maxLength={120}
        onChange={(e) => {
          setText(e.target.value);
          if (e.target.value.trim()) {
            setKnown(e.target.value);
            change([{ ids: [unit.id], set: { title: e.target.value } }], true);
          }
        }}
        onBlur={() => {
          if (!text.trim()) setText(unit.title);
        }}
      />
      {!text.trim() && <span className="text-xs font-medium text-red-700">Type a name, or leave the box to keep the old one.</span>}
    </label>
  );
}
