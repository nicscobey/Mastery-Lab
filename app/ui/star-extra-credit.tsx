"use client";

import { reach } from "@/app/ui/reach";
import { useId, useState } from "react";
import { Card } from "@/app/ui/card";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { validPoints, validTarget, type ExtraCreditItem, type ExtraCreditSettings } from "@/lib/star-extra-credit";
import { saveStarExtraCredit } from "@/lib/star-extra-credit-actions";

// Class settings › Extra credit for stars (docs/game-mode-design.md, GS3). Off
// unless the teacher adds one, for a unit or one practice. Its own item in
// Grades and the export: it never changes a practice's own grade. Students
// aren't told it exists unless the teacher chooses.

type Option = { id: string; title: string; name?: string };

export function StarExtraCredit({
  courseId,
  initial,
  units,
  practices,
  categories,
}: {
  courseId: string;
  initial: ExtraCreditItem[];
  units: Option[];
  practices: Option[];
  categories: Option[];
}) {
  const [items, setItems] = useState(initial);
  const titleOf = (i: ExtraCreditItem) =>
    i.unitId
      ? `Unit: ${units.find((u) => u.id === i.unitId)?.title ?? "Unit"}`
      : `Practice: ${practices.find((p) => p.id === i.reviewId)?.title ?? "Practice"}`;
  return (
    <Card title="Extra credit for stars">
      <div className="space-y-4 px-5 py-4" data-testid="star-extra-credit">
        <p className="text-sm text-slate-600">
          Off unless you add it. Students earn part of the points as they earn stars: half the target, half the
          points. It&rsquo;s its own extra-credit item in Grades and the export, and never changes a practice&rsquo;s
          grade. Students aren&rsquo;t told about it unless you choose below.
        </p>
        {items.map((i) => (
          <ItemEditor key={i.id} courseId={courseId} item={i} title={titleOf(i)} categories={categories} />
        ))}
        <AddItem
          courseId={courseId}
          units={units.filter((u) => !items.some((i) => i.unitId === u.id))}
          practices={practices.filter((p) => !items.some((i) => i.reviewId === p.id))}
          categories={categories}
          onAdded={(item) => setItems((list) => [...list, item])}
        />
      </div>
    </Card>
  );
}

function ItemEditor({ courseId, item, title, categories }: { courseId: string; item: ExtraCreditItem; title: string; categories: Option[] }) {
  const id = useId();
  const [v, setV] = useState(item);
  const [pointsText, setPointsText] = useState(String(item.points));
  const [targetText, setTargetText] = useState(String(item.starTarget));
  const save = useAutosave(async (s: ExtraCreditSettings) => saveStarExtraCredit(courseId, item.id, s));
  const change = (s: ExtraCreditSettings, now = true) => {
    setV((x) => ({ ...x, ...s }));
    if (now) save.saveNow(s);
    else save.schedule(s);
  };
  const points = Number(pointsText);
  const target = Number(targetText);
  return (
    <fieldset className="space-y-3 rounded-xl border border-slate-200 px-4 py-3" data-testid="extra-credit-item">
      <legend className="px-1 text-sm font-semibold text-slate-900">{title}</legend>
      <div className="flex flex-wrap items-end gap-x-5 gap-y-3 text-sm">
        <label className="space-y-1">
          <span className="block font-medium text-slate-700">Points</span>
          <input
            type="number"
            inputMode="decimal"
            min={0.01}
            max={100}
            step="any"
            value={pointsText}
            aria-invalid={!validPoints(points)}
            onChange={(e) => {
              setPointsText(e.target.value);
              const n = Number(e.target.value);
              if (validPoints(n)) change({ points: n }, false);
            }}
            className="h-10 w-24 rounded-lg border border-slate-300 px-3"
            data-testid="extra-credit-points"
          />
        </label>
        <label className="space-y-1">
          <span className="block font-medium text-slate-700">Star target</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={10000}
            step={1}
            value={targetText}
            aria-invalid={!validTarget(target)}
            onChange={(e) => {
              setTargetText(e.target.value);
              const n = Number(e.target.value);
              if (validTarget(n)) change({ starTarget: n }, false);
            }}
            className="h-10 w-28 rounded-lg border border-slate-300 px-3"
            data-testid="extra-credit-target"
          />
        </label>
        <label className="space-y-1">
          <span className="block font-medium text-slate-700">Gradebook category</span>
          <select
            value={v.categoryId}
            onChange={(e) => change({ categoryId: e.target.value })}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3"
            data-testid="extra-credit-category"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name ?? c.title}
              </option>
            ))}
          </select>
        </label>
        <SavedCheck state={save.state} error={save.error} />
      </div>
      {(!validPoints(points) || !validTarget(target)) && (
        <p className="text-sm text-red-700" role="alert">
          {!validPoints(points) ? "Points: more than 0 and at most 100. " : ""}
          {!validTarget(target) ? "Star target: a whole number from 1 to 10000. " : ""}
          The saved value stays until then.
        </p>
      )}
      <div className="space-y-1.5 text-sm text-slate-700">
        <Check id={`${id}-on`} label="On" checked={v.enabled} onChange={(b) => change({ enabled: b })} testId="extra-credit-on" />
        <Check
          id={`${id}-after`}
          label="Count stars earned after the due date too"
          checked={v.countAfterDue}
          onChange={(b) => change({ countAfterDue: b })}
          testId="extra-credit-after-due"
        />
        <Check
          id={`${id}-show`}
          label="Show it to students before the due date (otherwise they see it once it's due)"
          checked={v.showBeforeDue}
          onChange={(b) => change({ showBeforeDue: b })}
          testId="extra-credit-show"
        />
        <Check
          id={`${id}-target`}
          label="Tell students the star target"
          checked={v.showTarget}
          onChange={(b) => change({ showTarget: b })}
          testId="extra-credit-show-target"
        />
      </div>
    </fieldset>
  );
}

function Check({ id, label, checked, onChange, testId }: { id: string; label: string; checked: boolean; onChange: (b: boolean) => void; testId: string }) {
  return (
    <label htmlFor={id} className="flex min-h-8 cursor-pointer items-center gap-2">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-brand-600" data-testid={testId} />
      {label}
    </label>
  );
}

function AddItem({
  courseId,
  units,
  practices,
  categories,
  onAdded,
}: {
  courseId: string;
  units: Option[];
  practices: Option[];
  categories: Option[];
  onAdded: (item: ExtraCreditItem) => void;
}) {
  const [target, setTarget] = useState("");
  const [category, setCategory] = useState(categories[0]?.id ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (categories.length === 0) {
    return (
      <p className="text-sm text-slate-600" data-testid="extra-credit-needs-category">
        To add extra credit, first add a gradebook category under Gradebook categories on this page.
      </p>
    );
  }
  if (units.length === 0 && practices.length === 0) return null;
  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-3 text-sm">
      <label className="space-y-1">
        <span className="block font-medium text-slate-700">Add extra credit for</span>
        <select
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          className="h-10 max-w-72 rounded-lg border border-slate-300 bg-white px-3"
          data-testid="extra-credit-for"
        >
          <option value="">Choose a unit or a practice…</option>
          {units.length > 0 && (
            <optgroup label="Units">
              {units.map((u) => (
                <option key={u.id} value={`unit:${u.id}`}>
                  {u.title}
                </option>
              ))}
            </optgroup>
          )}
          {practices.length > 0 && (
            <optgroup label="One practice">
              {practices.map((p) => (
                <option key={p.id} value={`review:${p.id}`}>
                  {p.title}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      <label className="space-y-1">
        <span className="block font-medium text-slate-700">Category</span>
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-10 rounded-lg border border-slate-300 bg-white px-3">
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name ?? c.title}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className={primaryButtonClass}
        disabled={!target || pending}
        onClick={async () => {
          const [kind, id] = target.split(":");
          const settings: ExtraCreditSettings = {
            ...(kind === "unit" ? { unitId: id } : { reviewId: id }),
            categoryId: category,
            points: 2,
            starTarget: 100,
          };
          setPending(true);
          setError(null);
          const r = await reach(saveStarExtraCredit(courseId, null, settings));
          setPending(false);
          if (!r.ok || !r.id) {
            setError(r.error ?? "It wasn't added. Check your connection and try again.");
            return;
          }
          setTarget("");
          onAdded({
            id: r.id,
            unitId: settings.unitId ?? null,
            reviewId: settings.reviewId ?? null,
            categoryId: category,
            points: 2,
            starTarget: 100,
            countAfterDue: false,
            showBeforeDue: false,
            showTarget: false,
            enabled: true,
          });
        }}
        data-testid="extra-credit-add"
      >
        {pending ? "Adding…" : "Add extra credit"}
      </button>
      <p className="w-full text-xs text-slate-500">It starts at 2 points for 100 stars; change them after adding.</p>
      {error && (
        <p className="w-full text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
