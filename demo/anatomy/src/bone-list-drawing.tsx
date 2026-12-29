import { useState } from "react";
import { createRoot } from "react-dom/client";
import { BoneListPicker, ChangeBoneList } from "@/app/ui/bone-list-picker";
import { primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { PopUp } from "@/app/ui/pop-up";
import { listSays, STANDARD, type BoneList } from "@/lib/labs/dissection/bones";
import { plain, sizeOf, sizeSays } from "@/lib/labs/dissection/choose-bones";

// A drawing for Nic to look at: adding one bone lab from the library, and the
// list at the top of the unit. The picker is the app's own. It saves nothing.

const TABS = ["One lab, no list yet", "One lab, list already picked", "Changing the list"] as const;
type Tab = (typeof TABS)[number];
const LAB = "Bones: the skull", CLASS = "Anatomy and Physiology";
const inLab = (l: BoneList) => sizeSays(sizeOf(l, "skull-bones"));

function AddLab({ has, onAdd, onClose }: { has: BoneList | null; onAdd: (l: BoneList) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<BoneList>(STANDARD), list = has ?? draft;
  return (
    <PopUp title={`Add “${LAB}”`} size="form" onClose={onClose} strip={<><button type="button" className={secondaryButtonClass} onClick={onClose}>Cancel</button><button type="button" className={primaryButtonClass} disabled={sizeOf(list).bones === 0} onClick={() => onAdd(list)}>Add with the {listSays(list).split(",")[0]} list</button></>}>
      <p className="mb-2 text-sm text-slate-600">Where does it go? Students can’t see it until you assign it.</p>
      <p className="font-semibold text-navy">{CLASS}</p>
      <select aria-label="Unit" className="box-input mt-1 block w-full px-2"><option>Unit 2: Bones and joints</option></select>
      <section className="mt-4 border-t border-slate-300 pt-4">
        <h3 className="text-lg font-bold text-navy">Bone list</h3>
        {has ? (
          <>
            <p className="mt-1 text-slate-900">This class uses <b>{listSays(has)}</b>, so this lab will too.</p>
            <p className="mt-1 text-slate-700">In this lab, that’s {inLab(has)}.</p>
            <p className="mt-1 text-sm text-slate-600">To use another list, choose Change at the top of the unit. It’s for all of the class’s bone work, not just this lab.</p>
          </>
        ) : (
          <>
            <p className="mt-1 text-slate-900">This class has no bone list yet. <b>Pick it once, here.</b> The other bone labs you add to this class will use it too, and so will the unit’s practice, notes and test when they’re ready.</p>
            <p className="mt-2 mb-4 text-slate-700">In this lab, {listSays(draft)} is {inLab(draft)}.</p>
            <BoneListPicker value={draft} onChange={setDraft} />
          </>
        )}
      </section>
    </PopUp>
  );
}

const SAYS: Record<Tab, string> = {
  "One lab, no list yet": "You add one lab from Unit 2, and it’s the first thing in this class that uses a bone list. You pick the list before it’s added.",
  "One lab, list already picked": "You add one more lab later. The class is on Extended, so it says so, and there’s nothing to pick.",
  "Changing the list": "The list is always in sight at the top of the unit. Before you save a new one, it says what happens to work that’s already out.",
};

function Drawing() {
  const [tab, setTab] = useState<Tab>(TABS[0]), [open, setOpen] = useState(false), [list, setList] = useState<BoneList>(STANDARD), [said, setSaid] = useState("");
  const go = (t: Tab) => { setTab(t); setSaid(""); setOpen(false); };
  return (
    <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
      <p className="rounded-xl bg-amber-50 px-4 py-3 text-amber-900">This is a drawing. The buttons work so you can try it, but nothing is saved. Adding all of Unit 2 at once comes later, and will use this same picker.</p>
      <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Which part to look at">
        {TABS.map((t, i) => <button key={t} type="button" aria-pressed={tab === t} onClick={() => go(t)} className={tab === t ? primaryButtonClass : secondaryButtonClass}>{i + 1}. {t}</button>)}
      </div>
      <h1 className="mt-6 text-2xl font-bold text-navy">{tab}</h1>
      <p className="mt-1 max-w-2xl text-slate-700">{SAYS[tab]}</p>
      {tab !== TABS[2] ? (
        <section className="panel mt-4 flex flex-wrap items-center gap-4 p-4">
          <div className="min-w-0 flex-1"><h2 className="text-lg font-bold text-navy">{LAB}</h2><p className="text-sm text-slate-600">Lab from the library</p></div>
          <button type="button" className={primaryButtonClass} onClick={() => setOpen(true)}>Add to a class</button>
        </section>
      ) : (
        <section className="panel mt-4 overflow-hidden">
          <h2 className="px-4 pt-4 text-lg font-bold text-navy">Unit 2: Bones and joints</h2>
          <div className="mx-4 my-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-slate-100 px-4 py-2.5">
            <p className="min-w-0 flex-1"><b className="text-navy">Bone list:</b> {listSays(list)} <span className="text-slate-600">({sizeSays(sizeOf(list))})</span></p>
            <button type="button" className={smallSecondaryButtonClass} onClick={() => setOpen(true)}>Change</button>
          </div>
          <ul className="divide-y divide-slate-300 border-t border-slate-300">{["Bones: the skull", "Bones: the spine and chest", "Bones: the shoulder and arm"].map((n) => <li key={n} className="flex gap-4 px-4 py-3"><span className="w-12 shrink-0 text-sm text-slate-600">Lab</span><span className="font-semibold text-slate-900">{n}</span></li>)}</ul>
        </section>
      )}
      <p role="status" className="mt-4 font-semibold text-navy">{said}</p>
      {open && tab !== TABS[2] && <AddLab has={tab === TABS[1] ? plain("extended") : null} onClose={() => setOpen(false)} onAdd={(l) => { setOpen(false); setSaid(`Added “${LAB}” to ${CLASS}. It uses ${listSays(l)}: ${inLab(l)}.`); }} />}
      {open && tab === TABS[2] && <ChangeBoneList list={list} use={{ assigned: 2, students: 14 }} onClose={() => setOpen(false)} onSave={async (l) => { setList(l); setSaid("Saved."); return null; }} />}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Drawing />);
