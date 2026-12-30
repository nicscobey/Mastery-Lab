"use client";

import dynamic from "next/dynamic";
import { useId, useState } from "react";
import { primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { PopUp } from "@/app/ui/pop-up";
import { NOT_REACHED, reach } from "@/app/ui/reach";
import { useToast } from "@/app/ui/toast";
import { useTransition } from "@/app/ui/use-transition";
import { forgetPages } from "@/app/ui/way";
import { useInBrowser } from "@/app/ui/local-time";
import { itemsText, WhatToAddChip, WhatToAddHeading, WhatToAddRow } from "@/app/ui/what-to-add";
import type { LibraryItem } from "@/lib/library/kinds";
import { firstTicked, guessUnit, type LibraryClass } from "@/lib/library/place";
import { usesBoneList } from "@/lib/labs/dissection/labs";
import { usedListsSay } from "@/lib/labs/dissection/used-list";
import { addFromLibrary, undoFromLibrary, type Added, type Bring, type Place } from "@/lib/library-actions";
import { labActivityPath, notesPath, practicePath, testPath } from "@/lib/paths";
import type { LibraryBones } from "./bones";
import type { Into } from "./into";

// A bone lab says which bone list it will use (docs/labs/dissection-lab.md, "Adding one lab"). The step has every bone's name, so it's only loaded then.
const LibraryBoneStep = dynamic(() => import("@/app/ui/bone-list-step").then((m) => m.LibraryBoneStep), { ssr: false, loading: () => <p role="status">Checking the bone list…</p> });

const NONE = "none";
const NEW = "new";

const seeIt = (a: Added) => (a.activityId ? labActivityPath(a.courseId, a.activityId) : a.notes ? notesPath(a.courseId, a.notes.id) : a.practice ? practicePath(a.courseId, a.practice.id) : testPath(a.courseId, (a.check ?? a.test)!.id));

/** Every page it made. */
const pagesOf = (a: Added) => [
  ...(a.activityId ? [labActivityPath(a.courseId, a.activityId)] : []),
  ...(a.notes ? [notesPath(a.courseId, a.notes.id)] : []),
  ...(a.practice ? [practicePath(a.courseId, a.practice.id)] : []),
  ...[a.check, a.test].flatMap((t) => (t ? [testPath(a.courseId, t.id)] : [])),
];

/** What goes with a lesson, and what's said of it. Practice starts ticked. Notes and a check don't: not every class wants them. */
const EXTRAS: Record<Bring, { ticked: boolean; name: string; about: string }> = {
  notes: { ticked: false, name: "Its notes", about: "Slides to teach it yourself, with a handout and an answer key. They’re your own copy to change, and they go right after the lesson." },
  practice: { ticked: true, name: "Its practice", about: "Questions on each skill, as your own copy to change. It goes after the lesson." },
  check: { ticked: false, name: "Its check", about: "A quiz of five questions, to see who’s ready to move on. It’s your own copy to change, and it goes last." },
};
const BRINGS = Object.keys(EXTRAS) as Bring[];
/** What a lesson can bring to a class that may have some of it already, and which of it is ticked. */
function useBring(item: LibraryItem, cls?: LibraryClass) {
  const [ticked, setTicked] = useState<Record<Bring, boolean>>({ notes: EXTRAS.notes.ticked, practice: EXTRAS.practice.ticked, check: EXTRAS.check.ticked });
  const ids = { notes: item.notes, practice: item.goesWith, check: item.check };
  const offered = item.kind === "lesson" ? BRINGS.filter((k) => ids[k] && !cls?.has.some((h) => h.itemId === ids[k])) : [];
  return { offered, ticked, tick: (k: Bring, on: boolean) => setTicked((t) => ({ ...t, [k]: on })), bring: offered.filter((k) => ticked[k]) };
}

/** Adds, then says where it went, with a way there and Undo. Answers what went wrong, by class. */
function useAdd(item: LibraryItem, classes: LibraryClass[]) {
  const toast = useToast();
  return async (places: Place[], bring: Bring[] = [], shown: Record<string, string> = {}): Promise<{ error: string | null; problems: Record<string, string>; added: string[] }> => {
    const r = await reach(addFromLibrary(item.id, places, bring));
    // Couldn't reach the server: only an error came back.
    const added = r.added ?? [];
    if (added.length > 0) {
      const only = added.length === 1 ? places.find((p) => p.courseId === added[0].courseId)! : null;
      const cls = only && classes.find((c) => c.id === only.courseId);
      const unit = only && (only.newUnit?.trim() ?? cls?.units.find((u) => u.id === only.unitId)?.title);
      const draft = only?.into && cls?.drafts.find((d) => d.id === only.into);
      const where = !only ? `${added.length} classes` : unit ? `${unit} in ${cls?.name}` : `Materials in ${cls?.name}`;
      const came = BRINGS.filter((k) => added.some((a) => a.activityId && a[k]));
      const lists = usedListsSay(added.flatMap((a) => (a.boneList ? [{ className: classes.find((c) => c.id === a.courseId)?.name ?? "This class", list: a.boneList, shown: shown[a.courseId] }] : [])));
      toast({
        message: draft ? `Put its questions in “${draft.title}” in ${cls?.name}. Students can’t see it.` : `Added “${item.name}”${came.length > 0 ? `${came.length > 1 ? ", its " : " and its "}${came.join(", ").replace(/, (?=[^,]*$)/, " and ")}` : ""} to ${where}. Students can’t see ${item.kind === "notes" ? "them" : "it"} yet.${lists}`,
        link: only ? { href: seeIt(added[0]), label: "See it" } : undefined,
        // Lost on the way: it may have been undone. Asking again is safe, and brings the page up to date.
        undo: async () => {
          let r = await reach(undoFromLibrary(added));
          if (r.error === NOT_REACHED) r = await reach(undoFromLibrary(added));
          // A draft that was there already stays.
          if (!r.error) forgetPages(added.filter((a) => !places.some((p) => p.courseId === a.courseId && p.into)).flatMap(pagesOf));
          return r;
        },
      });
    }
    return { error: r.error ?? null, problems: Object.fromEntries((r.problems ?? []).map((p) => [p.courseId, p.error])), added: added.map((a) => a.courseId) };
  };
}

/** Add: straight into the class the teacher came from, or a box that asks which class and unit. */
export function AddButton({ item, classes, into, main = false }: { item: LibraryItem; classes: LibraryClass[]; into: Into | null; /** The page's one main button. */ main?: boolean }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const ready = useInBrowser();
  const add = useAdd(item, classes);
  const { offered, ticked, tick, bring } = useBring(item, into?.cls);
  const look = main ? primaryButtonClass : smallSecondaryButtonClass;
  if (into?.cls.has.some((h) => h.itemId === item.id)) {
    return (
      <button type="button" disabled className={main ? secondaryButtonClass : look}>
        In this class
      </button>
    );
  }
  // From a class with a draft test, a test still asks where its questions go. A bone lab always says which list it will use.
  const asks = !into || usesBoneList(item.id) || (item.kind === "test" && into.cls.drafts.length > 0);
  const go = () => {
    if (!into || asks) return setOpen(true);
    start(async () => {
      const r = await add([{ courseId: into.cls.id, unitId: into.unitId }], bring);
      setError(r.error ?? r.problems[into.cls.id] ?? null);
    });
  };
  // In a list there's no room to choose, so the button names what comes along.
  const says = !into ? "Add to a class" : offered.length === 0 || asks ? "Add" : main ? `Add ${itemsText(1 + bring.length)}` : bring.length > 0 ? `Add with its ${bring.join(" and ")}` : "Add";
  return (
    <>
      <button type="button" className={look} onClick={go} disabled={!ready || busy} aria-busy={busy} aria-label={`${says}: ${item.name}`} data-testid="library-add">
        {busy ? "Adding…" : says}
      </button>
      {main && into && offered.length > 0 && (
        <fieldset className="order-first flex basis-full flex-wrap gap-x-6 gap-y-2 pb-1 sm:justify-end" data-testid="library-extras">
          <legend className="mb-1.5 text-sm text-slate-900 sm:ml-auto">Checked items will be added with the lesson:</legend>
          {offered.map((k) => (
            <WhatToAddChip key={k} name={EXTRAS[k].name} on={ticked[k]} onChange={(on) => tick(k, on)} />
          ))}
        </fieldset>
      )}
      {error && (
        <p role="alert" className="basis-full text-sm text-red-700">
          {error}
        </p>
      )}
      {open && <AddBox item={item} classes={into ? [into.cls] : classes} unitId={into?.unitId} add={add} onClose={() => setOpen(false)} />}
    </>
  );
}

type Row = { on: boolean; unit: string; name: string; /** The draft a test's questions go in, or a new one. */ into: string };

function AddBox({ item, classes, unitId, add, onClose }: { item: LibraryItem; classes: LibraryClass[]; /** Picked already, coming from a class. */ unitId?: string | null; add: ReturnType<typeof useAdd>; onClose: () => void }) {
  const id = useId();
  const [rows, setRows] = useState<Record<string, Row>>(() => {
    const ticked = firstTicked(classes, item);
    return Object.fromEntries(classes.map((c) => [c.id, { on: ticked.includes(c.id), unit: (unitId === undefined ? guessUnit(c, item).unitId : unitId) ?? NONE, name: "", into: "" }]));
  });
  const { offered, ticked, tick, bring: wanted } = useBring(item);
  const bony = usesBoneList(item.id);
  const [bones, setBones] = useState<LibraryBones | null>(null);
  const [tries, setTries] = useState(0);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const change = (classId: string, next: Partial<Row>) => {
    setRows((r) => ({ ...r, [classId]: { ...r[classId], ...next } }));
    setProblems((p) => ({ ...p, [classId]: "" }));
  };
  // A unit deleted since this opened can't be picked: it's guessed again.
  const gone = (c: LibraryClass) => ![NONE, NEW].includes(rows[c.id].unit) && !c.units.some((u) => u.id === rows[c.id].unit);
  const unitOf = (c: LibraryClass) => (gone(c) ? (guessUnit(c, item).unitId ?? NONE) : rows[c.id].unit);
  const inClass = (c: LibraryClass) => c.has.find((h) => h.itemId === item.id);
  const chosen = classes.filter((c) => rows[c.id]?.on && !inClass(c));
  const one = classes.length === 1;
  // Every class has it: there's no class to choose, and nothing to add.
  const full = classes.every(inClass);
  const idOf = { notes: item.notes, practice: item.goesWith, check: item.check };
  const has = (c: LibraryClass, k: Bring) => c.has.some((h) => h.itemId === idOf[k]);
  // In every class picked already, so there's nothing to add.
  const everywhere = (k: Bring) => chosen.length > 0 && chosen.every((c) => has(c, k));
  const bring = wanted.filter((k) => !everywhere(k));
  /** How many go in a class: a class that has the practice gets one fewer. */
  const counts = new Set(chosen.map((c) => 1 + bring.filter((k) => !has(c, k)).length));
  const many = offered.length > 0 && counts.size === 1 ? ` ${itemsText([...counts][0])}` : "";
  /** The draft picked for a class, unless it's been assigned or removed since. */
  const draftIn = (c: LibraryClass) => (item.kind === "test" ? c.drafts.find((d) => d.id === rows[c.id].into) : undefined);

  if (classes.length === 0) {
    return (
      <PopUp title={`Add “${item.name}”`} onClose={onClose} size="question" testId="library-add-box" strip={<button type="button" className={primaryButtonClass} onClick={onClose}>OK</button>}>
        <p>You don’t have a class to add it to yet. An admin makes classes and adds you to them. The library will be here when you have one.</p>
      </PopUp>
    );
  }

  const submit = () => {
    const unnamed = chosen.filter((c) => !draftIn(c) && rows[c.id].unit === NEW && !rows[c.id].name.trim());
    if (unnamed.length > 0) return setProblems(Object.fromEntries(unnamed.map((c) => [c.id, "Enter a name for the new unit."])));
    start(async () => {
      setError(null);
      const r = await add(chosen.map((c) => (draftIn(c) ? { courseId: c.id, unitId: null, into: draftIn(c)!.id } : { courseId: c.id, unitId: [NONE, NEW].includes(unitOf(c)) ? null : unitOf(c), ...(rows[c.id].unit === NEW && { newUnit: rows[c.id].name }), ...(bones?.picks.includes(c.id) && { boneList: bones.list }) })), bring, bones?.shown);
      if (!r.error && Object.keys(r.problems).length === 0) return onClose();
      setError(r.error);
      setProblems(r.problems);
      // Someone may have picked a class's list meanwhile.
      setTries((n) => n + 1);
      // What did go in isn't tried again.
      setRows((now) => Object.fromEntries(Object.entries(now).map(([k, v]) => [k, r.added.includes(k) ? { ...v, on: false } : v])));
    });
  };

  return (
    <PopUp
      title={`Add “${item.name}”`}
      onClose={onClose}
      size={bony ? "form" : "question"}
      testId="library-add-box"
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            {full ? "Close" : "Cancel"}
          </button>
          <button type="button" className={primaryButtonClass} onClick={submit} disabled={busy || chosen.length === 0 || (bony && !bones?.ready)} aria-busy={busy} data-testid="library-add-go">
            {busy ? "Adding…" : chosen.length > 1 ? `Add${many} to ${chosen.length} classes` : chosen.length === 1 ? (bony && bones?.uses ? `Add with the ${bones.uses} list` : `Add${many}`) : full ? (one ? "Already in this class" : "Already in all your classes") : "Choose a class"}
          </button>
        </>
      }
    >
      <h3 className="font-bold text-navy">{full ? "Where it is" : "Where it goes"}</h3>
      {!full && <p className="mb-1 text-sm text-slate-600">{!one && "Checked classes get it. "}{item.kind === "notes" ? "Students can’t see them until you show them." : "Students can’t see it until you assign it."}</p>}
      <ul className="divide-y divide-slate-300">
        {classes.map((c) => {
          const row = rows[c.id];
          const there = inClass(c);
          if (!row) return null;
          return (
            <li key={c.id} className="py-3" data-testid="library-add-class">
              {one ? (
                <p className="font-semibold text-navy">{c.name}</p>
              ) : (
                <label className={`flex min-h-9 items-center gap-3 ${row.on || there ? "font-semibold text-navy" : "text-slate-600"}`}>
                  <input type="checkbox" checked={row.on && !there} disabled={Boolean(there)} onChange={(e) => change(c.id, { on: e.target.checked })} className="size-5 shrink-0" />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{c.name}</span>
                  {!row.on && !there && <span className="shrink-0 text-sm">Won’t be added here</span>}
                </label>
              )}
              <div className={one ? "" : "pl-8"}>
                {there ? (
                  <p className="text-sm text-slate-700">Already in {c.units.find((u) => u.id === there.unitId)?.title ?? "Materials, in no unit"}.</p>
                ) : (
                  row.on && (
                    <>
                      {item.kind === "test" && c.drafts.length > 0 && (
                        <label className="mt-1 mb-2 block text-sm font-semibold text-slate-900">
                          Put the questions in
                          <select value={draftIn(c)?.id ?? ""} onChange={(e) => change(c.id, { into: e.target.value })} className="box-input mt-1 block w-full px-2 font-normal" data-testid="library-into-draft">
                            <option value="">A new test draft</option>
                            {c.drafts.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.title} (your draft, {d.questions === 1 ? "1 question" : `${d.questions} questions`})
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {draftIn(c) ? (
                        <p className="text-sm text-slate-600">
                          It stays in {c.units.find((u) => u.id === draftIn(c)!.unitId)?.title ?? "Materials, in no unit"}. Your own questions don’t change.
                        </p>
                      ) : (
                        <>
                          <select aria-label={`Unit in ${c.name}`} value={unitOf(c)} onChange={(e) => change(c.id, { unit: e.target.value })} className="box-input mt-1 block w-full px-2">
                            {c.units.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.title}
                              </option>
                            ))}
                            <option value={NEW}>A new unit</option>
                            <option value={NONE}>No unit. Keep it in Materials</option>
                          </select>
                          {row.unit === NEW ? (
                            <label htmlFor={`${id}-${c.id}`} className="mt-2 block text-sm font-semibold text-slate-900">
                              Name of the new unit
                              <input id={`${id}-${c.id}`} value={row.name} maxLength={120} onChange={(e) => change(c.id, { name: e.target.value })} className="box-input mt-1 block w-full px-3 py-2 font-normal" />
                            </label>
                          ) : (
                            unitOf(c) === (guessUnit(c, item).unitId ?? NONE) && <p className="mt-1 text-sm text-slate-600">{guessUnit(c, item).why}</p>
                          )}
                        </>
                      )}
                    </>
                  )
                )}
                {row.on && !there && bring.some((k) => has(c, k)) && (
                  <p className="mt-1 text-sm text-slate-600">
                    {bring.filter((k) => has(c, k)).map((k) => EXTRAS[k].name).join(" and ").replace(/ and I/g, " and i")} won’t be added here again. This class has {bring.filter((k) => has(c, k)).length > 1 ? "them" : "it"}.
                  </p>
                )}
                {problems[c.id] && !there && (
                  <p role="alert" className="mt-1 text-sm text-red-700">
                    {gone(c) ? "The unit you picked was deleted. Check where it goes now, then choose Add again." : problems[c.id]}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {item.kind === "test" && chosen.length > 1 && <p className="border-t border-slate-300 pt-3 text-sm text-slate-700">Each class gets different questions, as far as they go.</p>}
      {bony && chosen.length > 0 && (
        <div className="mt-1 border-t-2 border-slate-300 pt-3">
          <LibraryBoneStep labId={item.id} classes={classes} chosen={chosen.map((c) => c.id).join(" ")} tries={tries} onReady={setBones} />
        </div>
      )}
      {offered.length > 0 && !full && (
        <section aria-labelledby={`${id}-what`} className="mt-1 border-t-2 border-slate-300 pt-3" data-testid="library-what">
          <WhatToAddHeading id={`${id}-what`} on={1 + bring.length} of={1 + offered.length} />
          <div className="mt-1 divide-y divide-slate-300">
            <WhatToAddRow name={`The lesson, “${item.name}”`} on />
            {offered.map((k) => (
              <WhatToAddRow key={k} name={EXTRAS[k].name} about={EXTRAS[k].about} on={ticked[k]} onChange={(on) => tick(k, on)} already={everywhere(k) ? (chosen.length > 1 ? "Already in these classes" : "Already in this class") : undefined} />
            ))}
          </div>
        </section>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </PopUp>
  );
}
