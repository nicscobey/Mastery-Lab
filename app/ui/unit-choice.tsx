"use client";

import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { PopUp } from "@/app/ui/pop-up";
import { useToast } from "@/app/ui/toast";
import { moveMaterials, moveToNewUnit, type MaterialResult } from "@/lib/materials-actions";
import type { Material } from "@/lib/materials";

// Which unit a thing is in (docs/materials-design.md §5): a box on the thing's
// own page, and the pop-up Materials moves things with. Both can make a unit.

export type Movable = Pick<Material, "id" | "refId" | "kind" | "title">;
type Unit = { id: string; title: string };

const NONE = "none";
const NEW = "new";
const itemsOf = (items: Movable[]) => items.map(({ id, refId, kind, title }) => ({ id, refId, kind, title }));

/** "Unit [Unit 4 ▾]" at the top of a thing's page: choosing another moves it at once. */
export function UnitBox({ courseId, item, unitId, units }: { courseId: string; item: Movable; unitId: string | null; units: Unit[] }) {
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [pending, startTransition] = useTransition();
  const move = (to: string | null) =>
    startTransition(async () => {
      const r = await moveMaterials(courseId, itemsOf([item]), to);
      setError(r.error ?? null);
      setSaid(r.error ? null : to ? "Moved" : "Moved. It’s in Materials.");
    });
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
      <label className="inline-flex min-w-0 items-center gap-2 font-medium text-slate-700">
        Unit
        <select
          value={unitId ?? NONE}
          disabled={pending}
          aria-busy={pending}
          onChange={(e) => (e.target.value === NEW ? setNaming(true) : move(e.target.value === NONE ? null : e.target.value))}
          className="box-input min-h-8 max-w-64 min-w-0 px-2 font-normal max-sm:max-w-52"
          data-testid="unit-box"
        >
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.title}
            </option>
          ))}
          <option value={NONE}>No unit</option>
          <option value={NEW}>Make a new unit…</option>
        </select>
      </label>
      <span role="status" className="text-xs text-slate-600">
        {pending ? "Moving…" : said}
      </span>
      {error && (
        <span role="alert" className="text-xs text-red-700">
          {error}
        </span>
      )}
      {naming && <MoveTo courseId={courseId} items={[item]} units={units} from={unitId} startNew onClose={() => setNaming(false)} />}
    </span>
  );
}

/** Moves one thing or several: to a unit, to No unit, or to a unit made here. */
export function MoveTo({
  courseId,
  items,
  units,
  from,
  startNew = false,
  onClose,
  onMoved,
}: {
  courseId: string;
  items: Movable[];
  units: Unit[];
  /** The unit they're all in now; undefined: several. */
  from?: string | null;
  startNew?: boolean;
  onClose: () => void;
  onMoved?: () => void;
}) {
  const id = useId();
  const toast = useToast();
  const [to, setTo] = useState(startNew || units.length === 0 ? NEW : "");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const what = items.length === 1 ? items[0].title : `${items.length} things`;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!to) return setError("Choose where it goes.");
    startTransition(async () => {
      const list = itemsOf(items);
      const r: MaterialResult = to === NEW ? await moveToNewUnit(courseId, list, name) : await moveMaterials(courseId, list, to === NONE ? null : to);
      if (r.error) return setError(r.error);
      const place = to === NEW ? name.trim() : units.find((u) => u.id === to)?.title;
      const moved = items.length === 1 ? `“${what}” is` : `${what} are`;
      toast({ message: to === NONE ? `${moved} in no unit now. Find ${items.length === 1 ? "it" : "them"} in Materials.` : `${moved} now in ${place}.` });
      onMoved?.();
      onClose();
    });
  };
  return (
    <PopUp
      title={from === null && items.length === 1 ? "Put in a unit" : "Move to a unit"}
      onClose={onClose}
      size="question"
      testId="move-to"
      strip={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="submit" form={id} disabled={pending} aria-busy={pending} className={primaryButtonClass}>
            {pending ? "Moving…" : to === NEW ? "Make the unit and move" : "Move"}
          </button>
        </>
      }
    >
      <form id={id} onSubmit={submit} className="space-y-3 text-sm">
        <label className="block font-semibold text-slate-900">
          Where does {items.length === 1 ? `“${what}”` : what} go?
          <select value={to} onChange={(e) => (setTo(e.target.value), setError(null))} className={`${inputClass} font-normal`}>
            <option value="" disabled>
              Choose…
            </option>
            {units
              .filter((u) => u.id !== from)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.title}
                </option>
              ))}
            {from !== null && <option value={NONE}>No unit</option>}
            <option value={NEW}>Make a new unit…</option>
          </select>
        </label>
        {to === NEW && (
          <label className="block font-semibold text-slate-900">
            New unit
            <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoFocus placeholder="e.g. Unit 3: Stoichiometry" className={`${inputClass} font-normal`} />
          </label>
        )}
        {to === NONE && <p className="text-slate-600">{items.length === 1 ? "It stays" : "They stay"} in Materials. Students find what they can see under “Other assignments”.</p>}
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">
            {error}
          </p>
        )}
      </form>
    </PopUp>
  );
}
