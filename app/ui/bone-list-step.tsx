"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BoneListPicker, ListChangeNote } from "@/app/ui/bone-list-picker";
import { primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { PopUp } from "@/app/ui/pop-up";
import { reach } from "@/app/ui/reach";
import { useTransition } from "@/app/ui/use-transition";
import type { LibraryBones } from "@/app/ui/library/bones";
import { boneListsOf, type ClassList } from "@/lib/bone-list-actions";
import { listSays, STANDARD, type BoneList } from "@/lib/labs/dissection/bones";
import { sameList, sizeOf, sizeSays } from "@/lib/labs/dissection/choose-bones";
import { regionIdOf } from "@/lib/labs/dissection/labs";

// Adding one bone lab (docs/labs/dissection-lab.md, "Adding one lab"): which
// list it will use, said before it's added. A class with a list keeps it. One
// without picks it here, once. For any way of adding a lab, to one class or
// several. It has every bone's name in it: load it only when it's opened.

/** Loaded each time the step opens or `classIds` changes. Undefined: on its way; null: it didn't come. */
export function useClassLists(classIds: string[]) {
  const key = classIds.join(" ");
  const [got, setGot] = useState<{ key: string; lists: Record<string, ClassList> | null }>();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let here = true;
    reach(boneListsOf(key.split(" ").filter(Boolean))).then((r) => here && setGot({ key, lists: r.lists ?? null }), () => here && setGot({ key, lists: null }));
    return () => { here = false; };
  }, [key, tries]);
  return { lists: got?.key === key ? got.lists : undefined, again: () => { setGot(undefined); setTries((n) => n + 1); } };
}

/** Which classes pick now: no list yet, and theirs to change. */
export const picksNow = (lists: Record<string, ClassList> | null | undefined) => Object.entries(lists ?? {}).filter(([, c]) => !c.picked && c.canChange).map(([id]) => id);

/** What the step says, and the picker if a class has no list yet. */
export function BoneListStep({ labId, classes, lists, again, value, onChange }: { labId: string; classes: { id: string; name: string }[]; lists: Record<string, ClassList> | null | undefined; again: () => void; value: BoneList; onChange: (list: BoneList) => void }) {
  const inLab = (l: BoneList) => sizeSays(sizeOf(l, regionIdOf(labId)));
  const now = picksNow(lists), one = classes.length === 1;
  const names = (ids: string[]) => classes.filter((c) => ids.includes(c.id)).map((c) => c.name).join(", ");
  return (
    <section data-testid="bone-list-step">
      <h3 className="text-lg font-bold text-navy">Bone list</h3>
      {lists === undefined && <p role="status" className="mt-1 text-slate-700">Checking the class’s bone list…</p>}
      {lists === null && (
        <div role="alert" className="mt-1">
          <p className="text-red-700">The class’s bone list didn’t load, so we can’t say which one this lab would use. Check your connection, then try again.</p>
          <button type="button" className={`${smallSecondaryButtonClass} mt-2`} onClick={again}>
            Try again
          </button>
        </div>
      )}
      {lists &&
        classes.filter((c) => lists[c.id] && !now.includes(c.id)).map((c) => {
          const has = lists[c.id];
          return (
            <div key={c.id} className="mt-2" data-testid="bone-list-has">
              <p className="text-slate-900">
                {one ? "This class" : c.name} uses <b>{listSays(has.list)}</b>, so this lab will too. In this lab, that’s {inLab(has.list)}.
              </p>
              {sizeOf(has.list, regionIdOf(labId)).bones === 0 && <p className="mt-1 font-semibold text-amber-900">That list leaves out every bone in this lab, so students would have nothing to do in it.</p>}
              <p className="mt-1 text-sm text-slate-600">
                {has.canChange ? "To use another list, add the lab, then choose Change at the top of a unit with a bone lab in it. The list is for all of the class’s bone work, not just this lab." : "A teacher who can change the class’s settings can pick another list."}
              </p>
            </div>
          );
        })}
      {now.length > 0 && (
        <>
          <p className="mt-2 text-slate-900">
            {one ? "This class has no bone list yet." : `No bone list yet: ${names(now)}.`} <b>Pick it once, here.</b> {now.length === 1 ? "The class’s other bone labs use it too." : "It becomes the list for each of these classes, and their other bone labs use it too."}
          </p>
          <p className="mt-2 mb-4 text-slate-700" role="status">
            In this lab, {listSays(value)} is {inLab(value)}.
          </p>
          {/* Bone labs already out have used Standard until now. */}
          {!sameList(value, STANDARD) && now.filter((id) => lists![id].assigned + lists![id].students > 0).map((id) => (
            <div key={id}>
              {!one && <p className="font-semibold text-navy">{names([id])}</p>}
              <ListChangeNote use={lists![id]} />
            </div>
          ))}
          <BoneListPicker value={value} onChange={onChange} />
          {sizeOf(value).bones > 0 && sizeOf(value, regionIdOf(labId)).bones === 0 && <p role="alert" className="mt-3 font-semibold text-red-700">This list leaves out every bone in this lab. Check at least one of them.</p>}
        </>
      )}
    </section>
  );
}

/** Whether the lab can be added with what's picked. */
export const stepReady = (labId: string, lists: Record<string, ClassList> | null | undefined, value: BoneList) => Boolean(lists) && (picksNow(lists).length === 0 || sizeOf(value, regionIdOf(labId)).bones > 0);

/** The step for the classes checked in the library's Add. Says up when the lab can be added, and which classes pick `list` now. */
export function LibraryBoneStep({ labId, classes, chosen, tries, onReady }: { labId: string; /** Every class it could go in: their lists are loaded once. */ classes: { id: string; name: string }[]; /** The checked ones' ids, with spaces between. */ chosen: string; /** Counts up to load the lists again. */ tries: number; onReady: (now: LibraryBones) => void }) {
  const { lists: all, again } = useClassLists(classes.map((c) => c.id));
  const [draft, setDraft] = useState<BoneList>(STANDARD);
  const seen = useRef(tries);
  useEffect(() => {
    if (seen.current === tries) return;
    seen.current = tries;
    again();
  });
  const lists = useMemo(() => all && Object.fromEntries(Object.entries(all).filter(([id]) => chosen.split(" ").includes(id))), [all, chosen]);
  useEffect(() => {
    const picks = picksNow(lists), one = chosen.includes(" ") ? null : picks.length ? draft : lists?.[chosen]?.list;
    onReady({ ready: stepReady(labId, lists, draft), picks, list: draft, uses: one ? listSays(one).split(",")[0] : null, shown: Object.fromEntries(Object.entries(lists ?? {}).map(([id, c]) => [id, listSays(picks.includes(id) ? draft : c.list)])) });
  }, [labId, lists, draft, chosen, onReady]);
  return <BoneListStep labId={labId} classes={classes.filter((c) => chosen.split(" ").includes(c.id))} lists={lists} again={again} value={draft} onChange={setDraft} />;
}

/** The step by itself, for "+ Add lab": one lab, one class. */
export function AddBoneLab({ labId, labName, courseId, about, onAdd, onClose }: { labId: string; labName: string; courseId: string; /** Where it goes, and whether it's assigned. */ about: ReactNode; /** With the list picked now, if there was none, and what the box says it will use. Answers what went wrong. */ onAdd: (list: BoneList | null, shown: string | null) => Promise<string | null>; onClose: () => void }) {
  const { lists, again } = useClassLists([courseId]);
  const [draft, setDraft] = useState<BoneList>(STANDARD);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const picks = picksNow(lists).length > 0, uses = picks ? draft : lists?.[courseId]?.list;
  const add = () =>
    start(async () => {
      setError(null);
      const problem = await onAdd(picks ? draft : null, uses ? listSays(uses) : null);
      setError(problem);
      // The class may have a list by now.
      if (problem) again();
    });
  return (
    <PopUp
      title={`Add “${labName}”`}
      size="form"
      testId="add-bone-lab"
      onClose={onClose}
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={primaryButtonClass} disabled={busy || !stepReady(labId, lists, draft)} aria-busy={busy} onClick={add} data-testid="add-bone-lab-go">
            {busy ? "Adding…" : uses ? `Add with the ${listSays(uses).split(",")[0]} list` : "Add"}
          </button>
        </>
      }
    >
      <div className="mb-4 text-slate-700">{about}</div>
      {error && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-red-700">
          {error}
        </p>
      )}
      <BoneListStep labId={labId} classes={[{ id: courseId, name: "This class" }]} lists={lists} again={again} value={draft} onChange={setDraft} />
    </PopUp>
  );
}
