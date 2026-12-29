"use client";

import { useId, useState } from "react";
import { primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { PopUp } from "@/app/ui/pop-up";
import { LIST_CALLED, LIST_NAMES, listSays, type BoneList, type ListName } from "@/lib/labs/dissection/bones";
import { idsOn, movedTo, plain, PLACES, sameList, sizeOf, sizeSays, ticked } from "@/lib/labs/dissection/choose-bones";

// A class's bone list (docs/labs/dissection-lab.md, "Bone lists"): the picker,
// and the pop-up that changes it. A check always means the name is on the list: the same rule and words as "Add to class" (what-to-add.tsx).
// It has every bone's name in it: load it only when it's opened (next/dynamic).

const ABOUT: Record<ListName, string> = {
  essentials: "The major bones, and the few parts everyone should know.",
  standard: "A full list for a high school class.",
  extended: "For an advanced class: every marking, and each wrist bone by name.",
};

export function BoneListPicker({ value, onChange }: { value: BoneList; onChange: (list: BoneList) => void }) {
  const name = useId();
  const on = idsOn(value), size = sizeOf(value), changed = value.add.length + value.drop.length > 0;
  const box = "flex min-h-9 items-start gap-3 py-1 pr-1";
  const tick = (id: string, label: string, strong: boolean, note = "") => (
    <label className={`${box} ${strong ? "" : "text-sm"}`}>
      <input type="checkbox" className="mt-0.5 size-5 shrink-0" checked={on.has(id)} onChange={(e) => onChange(ticked(value, id, e.target.checked))} />
      <span className="min-w-0">
        <span className={on.has(id) ? `text-slate-900 ${strong ? "font-semibold" : ""}` : "text-slate-600"}>{label}</span>
        {note}
      </span>
      <span className={`ml-auto shrink-0 text-sm ${on.has(id) ? "text-accent-700" : "text-slate-600"}`} aria-hidden>
        {on.has(id) ? "On the list" : "Not on the list"}
      </span>
    </label>
  );
  return (
    <div data-testid="bone-list-picker">
      <fieldset>
        <legend className="font-semibold text-navy">How many names do students learn?</legend>
        <div className="mt-2 grid gap-2">
          {LIST_NAMES.map((l) => (
            <label key={l} className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 ${value.list === l ? "border-navy bg-slate-50" : "border-slate-300 bg-white"}`}>
              <input type="radio" name={name} className="mt-0.5 size-5 shrink-0" checked={value.list === l} onChange={() => onChange(movedTo(value, l))} />
              <span className="min-w-0">
                <b className="text-navy">{LIST_CALLED[l]}</b>
                <span className="text-slate-700">: {sizeSays(sizeOf(plain(l)))}</span>
                <span className="block text-sm text-slate-600">{ABOUT[l]}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="mt-3 text-slate-900" role="status">
        {size.bones === 0 ? <b>Nothing is on this list. Check at least one bone.</b> : <><b>{listSays(value)}:</b> {sizeSays(size)} on this list.</>}
      </p>
      {changed && (
        <button type="button" className={`${smallSecondaryButtonClass} mt-2`} onClick={() => onChange(plain(value.list))}>
          Undo the changes to {LIST_CALLED[value.list]}
        </button>
      )}
      <h3 className="mt-4 font-semibold text-navy">What’s on the list</h3>
      <p className="text-sm text-slate-700">
        <b>Checked names are on this list. Unchecked names are left out.</b> Students are only asked for names on the list. Leaving out a bone leaves out its parts.
      </p>
      <div className="mt-2 grid gap-2">
        {PLACES.map((p) => {
          const ids = p.bones.flatMap((b) => [b.id, ...b.parts.map((x) => x.id)]);
          return (
            <details key={p.id} className="rounded-xl border border-slate-300">
              <summary className="cursor-pointer px-3 py-2.5 font-semibold text-slate-900">
                {p.name} <span className="font-normal text-slate-600">({ids.filter((id) => on.has(id)).length} of {ids.length} names on the list)</span>
              </summary>
              <ul className="border-t border-slate-300 px-3 py-2">
                {p.bones.map((b) => (
                  <li key={b.id}>
                    {tick(b.id, b.name, true)}
                    {b.parts.length > 0 && (
                      <ul className="pl-8 sm:columns-2">
                        {b.parts.map((x) => (
                          <li key={x.id} className="break-inside-avoid">{tick(x.id, x.name, false, b.parts.some((y) => y.of === x.id) ? " (all of them as one name)" : "")}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </div>
  );
}

/** Work in the class that uses the list now. */
export type BoneListUse = { /** Bone labs assigned to a period. */ assigned: number; /** Students who've started or handed in one. */ students: number };

const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** What a new list does to work that's already out. */
export function ListChangeNote({ use }: { use: BoneListUse | null | undefined }) {
  if (use && use.assigned === 0 && use.students === 0) return null;
  return (
    <div className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-amber-900" data-testid="bone-list-change-note">
      {use === undefined ? (
        <p>Checking what’s assigned…</p>
      ) : (
        <>
          <p className="font-semibold">{use ? `${many(use.assigned, "bone lab is", "bone labs are")} assigned in this class.` : "Bone labs may be assigned in this class."}</p>
          <ul className="mt-1 list-disc pl-5 text-sm">
            <li>{use?.students ? `${many(use.students, "student has", "students have")} started or handed in work. That work keeps the list it was started with, and its score.` : "Work that’s been started or handed in keeps its list and its score."}</li>
            <li>Students who start after you save get the new list. So students in one class can have different lists.</li>
          </ul>
        </>
      )}
    </div>
  );
}

/** Change…: the class's list again, with what it does to work that's out. */
export function ChangeBoneList({ list, use, onSave, onClose }: { list: BoneList; use: BoneListUse | null | undefined; /** Answers what went wrong. */ onSave: (list: BoneList) => Promise<string | null>; onClose: () => void }) {
  const [draft, setDraft] = useState(list);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const same = sameList(draft, list), none = sizeOf(draft).bones === 0;
  const save = async () => {
    setBusy(true);
    setError(null);
    const problem = await onSave(draft);
    setBusy(false);
    if (problem) setError(problem);
    else onClose();
  };
  return (
    <PopUp
      title="Change the bone list"
      size="form"
      testId="change-bone-list"
      onClose={onClose}
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={primaryButtonClass} disabled={busy || same || none || use === undefined} aria-busy={busy} onClick={save}>
            {busy ? "Saving…" : same ? "No changes yet" : "Save the new list"}
          </button>
        </>
      }
    >
      <p className="mb-4 text-slate-700">It’s one list for the whole class, in every period.</p>
      <ListChangeNote use={use} />
      <BoneListPicker value={draft} onChange={setDraft} />
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}
    </PopUp>
  );
}
