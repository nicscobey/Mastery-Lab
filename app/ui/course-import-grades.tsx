"use client";

import { useState } from "react";
import { Card } from "@/app/ui/card";
import { inputClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { lateWords, setupProblem, type CategoryChoice, type GradeSetup } from "@/lib/canvas-course/grade-setup";
import { countOf, type ImportItem } from "@/lib/canvas-course/report";
import type { ClassGrades } from "@/lib/course-import-data";
import type { ImportChoice } from "@/lib/course-import-actions";
import { parseWeight, weightTotal } from "@/lib/gradebook";

// The review step's grade setup (docs/canvas-grade-setup-design.md): Canvas's
// assignment groups as grade categories, the late rules, due dates, hand-ins
// and points. Ready to use as it is; every change saves as it's made.

const graded = (i: ImportItem) => i.include && Boolean(i.grade?.counts) && i.target !== "resource";

export function GradeSetupCard({
  setup,
  items,
  has,
  dateShift,
  suggestedShift,
  tableShift,
  onChange,
  onDateShift,
  change,
}: {
  setup: GradeSetup;
  items: ImportItem[];
  /** What the class has already. */
  has: ClassGrades;
  /** Days the dates move by, and what the import suggests. */
  dateShift: number;
  suggestedShift: number;
  /** The home-page table asks about moving dates already. */
  tableShift: boolean;
  onChange: (next: GradeSetup, typing?: boolean) => void;
  onDateShift: (days: number) => void;
  change: (choices: ImportChoice[]) => void;
}) {
  const counts = new Map<string, number>();
  for (const i of items) if (graded(i) && i.grade!.group) counts.set(i.grade!.group, (counts.get(i.grade!.group) ?? 0) + 1);
  const own = has.categories.length > 0;
  // A class with categories keeps weighting them, or not, as it does now.
  const weighted = own ? has.weighted : setup.weighted;
  const setRow = (id: string, set: Partial<CategoryChoice>, typing = false) =>
    onChange({ ...setup, categories: setup.categories.map((c) => (c.source_id === id ? { ...c, ...set } : c)) }, typing);

  const total = weightTotal([...has.categories.map((c) => c.weight), ...setup.categories.filter((c) => c.include && !c.existing_id).map((c) => c.weight)]);
  const problem = setupProblem(setup, has.categories);
  const any = own || setup.categories.some((c) => c.include);

  const due = items.filter((i) => i.include && i.grade?.dueAt && i.target !== "resource");
  // Only a date still to come can be filled in.
  const [now] = useState(() => Date.now());
  const past = due.filter((i) => Date.parse(i.grade!.dueAt!) + dateShift * 86_400_000 <= now).length;
  const sample = due[0]?.grade?.dueAt ?? null;
  const online = items.filter((i) => i.include && i.grade?.handsIn === "online");
  const paper = items.filter((i) => i.include && i.grade?.handsIn === "paper");
  const pointed = items.filter((i) => i.include && (i.grade?.points ?? 0) > 0 && (i.target === "practice" || i.target === "hand_in"));
  const become = (list: ImportItem[], on: boolean) => change([{ ids: list.map((i) => i.id), set: { target: on ? "hand_in" : "resource" } }]);

  return (
    <Card title="Grade setup" description="From your Canvas assignment groups. Each item goes into its category by itself.">
      <div className="space-y-5 px-5 py-4 text-sm text-slate-700" data-testid="import-grades">
        {setup.categories.length > 0 && (
          <div className="space-y-3">
            {own && <p>Your class already has grade categories. They keep their names and weights, and Canvas&rsquo;s items go into them.</p>}
            <div className="table-box">
              <table className="site-table w-full min-w-[36rem] text-sm">
                <thead>
                  <tr>
                    <th scope="col" className="py-2">Canvas group</th>
                    <th scope="col" className="py-2">Category here</th>
                    {weighted && <th scope="col" className="w-28 py-2">Weight</th>}
                    <th scope="col" className="w-20 py-2">Items</th>
                  </tr>
                </thead>
                <tbody>
                  {setup.categories.map((c) => (
                    <Row key={c.source_id} row={c} items={counts.get(c.source_id) ?? 0} has={has} weighted={weighted} set={(s, typing) => setRow(c.source_id, s, typing)} />
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-slate-600">
                {weighted ? "You can change weights any time in Class settings." : "Categories aren’t weighted: every point counts the same, as in Canvas."}
              </p>
              {weighted && any && (
                <span className={`font-medium ${total.ok ? "text-emerald-700" : "text-amber-800"}`} data-testid="import-weight-total">
                  {total.text}
                </span>
              )}
            </div>
            {problem && (
              <p role="alert" className="font-medium text-red-700" data-testid="import-grades-problem">
                {problem}
              </p>
            )}
          </div>
        )}

        <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
          {setup.late && lateWords(setup.late) !== (has.late && lateWords(has.late)) && (
            <Option
              checked={setup.use_late}
              onChange={(v) => onChange({ ...setup, use_late: v })}
              label="Late and missing work, as in Canvas"
              help={`${lateWords(setup.late)}${has.late ? ` Your class now: ${lateWords(has.late)}` : ""}`}
              testId="import-late"
            />
          )}
          {due.length > 0 && (
            <div className="space-y-2">
              <Option
                checked={setup.use_due}
                onChange={(v) => onChange({ ...setup, use_due: v })}
                label={countOf(due.length, "due date")}
                help={
                  past === due.length
                    ? "They’re all in the past, so Due starts blank when you assign."
                    : `Each one is filled in for you when you assign the item. Nothing shows to students before that.${past > 0 ? ` ${past.toLocaleString("en-US")} already past: those start blank.` : ""}`
                }
                testId="import-due"
              />
              {setup.use_due && suggestedShift !== 0 && !tableShift && (
                <div className="pl-7">
                  <Option
                    checked={dateShift !== 0}
                    onChange={(v) => onDateShift(v ? suggestedShift : 0)}
                    label="Move them to this school year"
                    help={
                      <>
                        By {Math.round(Math.abs(suggestedShift) / 7)} weeks, so a Monday stays a Monday
                        {sample && (
                          <>
                            : <LocalTime value={sample} dateOnly /> becomes <LocalTime value={new Date(Date.parse(sample) + suggestedShift * 86_400_000).toISOString()} dateOnly />
                          </>
                        )}
                        .
                      </>
                    }
                    testId="import-move-due"
                  />
                </div>
              )}
            </div>
          )}
          {online.length > 0 && (
            <Option
              checked={online.every((i) => i.target === "hand_in")}
              onChange={(v) => become(online, v)}
              label={`${countOf(online.length, "online hand-in")}`}
              help="Students hand in photos or a PDF, and you grade them here. Unticked, they’re only instructions to read."
              testId="import-online"
            />
          )}
          {paper.length > 0 && (
            <Option
              checked={paper.every((i) => i.target === "hand_in")}
              onChange={(v) => become(paper, v)}
              label={`${paper.length.toLocaleString("en-US")} graded on paper or in class`}
              help="They become hand-ins too, so they have a place in Grades. Type the scores there, or let students send a photo."
              testId="import-paper"
            />
          )}
          {pointed.length > 0 && (
            <Option
              checked={setup.use_points}
              onChange={(v) => onChange({ ...setup, use_points: v })}
              label={`Points on ${countOf(pointed.length, "practice or hand-in", "practices and hand-ins")}`}
              help="The same as in Canvas. Unticked, each is worth 10."
              testId="import-points"
            />
          )}
        </div>
      </div>
    </Card>
  );
}

function Option({ checked, onChange, label, help, testId }: { checked: boolean; onChange: (v: boolean) => void; label: string; help: React.ReactNode; testId: string }) {
  return (
    <label className="flex items-start gap-3">
      <input type="checkbox" data-testid={testId} checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-brand-600" />
      <span>
        <span className="font-medium text-slate-900">{label}</span>
        <span className="block text-slate-600">{help}</span>
      </span>
    </label>
  );
}

const NEW = "new";
const NONE = "none";

function Row({ row, items, has, weighted, set }: { row: CategoryChoice; items: number; has: ClassGrades; weighted: boolean; set: (s: Partial<CategoryChoice>, typing?: boolean) => void }) {
  const [name, setName] = useState(row.name);
  const [weight, setWeight] = useState(String(row.weight));
  const place = !row.include ? NONE : (row.existing_id ?? NEW);
  const mine = has.categories.find((c) => c.id === row.existing_id);
  const zero = weighted && row.include && (mine ? mine.weight : row.weight) === 0;
  return (
    <tr data-testid="import-category">
      <th scope="row" className="py-2 pr-3 text-left font-medium text-slate-900">
        {row.canvas}
      </th>
      <td className="py-2 pr-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-44">
            <select
              aria-label={`Where ${row.canvas} goes`}
              className={`${inputClass} mt-0`}
              value={place}
              onChange={(e) => {
                const v = e.target.value;
                set(v === NONE ? { include: false } : { include: true, existing_id: v === NEW ? null : v });
              }}
            >
              <option value={NEW}>New category</option>
              {has.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value={NONE}>No category</option>
            </select>
          </div>
          {place === NEW && (
            <div className="min-w-40 flex-1">
              <input
                aria-label={`Category name for ${row.canvas}`}
                className={`${inputClass} mt-0`}
                value={name}
                maxLength={60}
                onChange={(e) => {
                  setName(e.target.value);
                  if (e.target.value.trim()) set({ name: e.target.value }, true);
                }}
                onBlur={() => {
                  if (!name.trim()) setName(row.name);
                }}
              />
            </div>
          )}
        </div>
        {row.include && !mine && row.drop > 0 && <span className="mt-1 block text-slate-600">Drops the lowest {row.drop === 1 ? "score" : `${row.drop} scores`}.</span>}
        {zero && <span className="mt-1 block text-slate-600">Stays out of the class grade while it&rsquo;s worth 0%.</span>}
      </td>
      {weighted && (
        <td className="py-2 pr-3">
          {place === NEW ? (
            <>
              <span className="flex items-center gap-1">
                <input
                  aria-label={`${row.name} weight, percent`}
                  inputMode="decimal"
                  className={`${inputClass} mt-0 w-20 text-right`}
                  value={weight}
                  aria-invalid={parseWeight(weight) === null}
                  onChange={(e) => {
                    setWeight(e.target.value);
                    const n = parseWeight(e.target.value);
                    if (n !== null) set({ weight: n }, true);
                  }}
                  onBlur={() => {
                    if (parseWeight(weight) === null) setWeight(String(row.weight));
                  }}
                />
                <span className="text-slate-600">%</span>
              </span>
              {parseWeight(weight) === null && <span className="mt-1 block text-xs font-medium text-red-700">A number from 0 to 100.</span>}
            </>
          ) : (
            <span className="text-slate-600">{mine ? `${mine.weight}%` : ""}</span>
          )}
        </td>
      )}
      <td className="py-2 text-slate-600">{items}</td>
    </tr>
  );
}
