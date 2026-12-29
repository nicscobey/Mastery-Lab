import { useState } from "react";
import { createRoot } from "react-dom/client";
import { primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { PopUp } from "@/app/ui/pop-up";
import { bonesIn, LIST_CALLED, LIST_NAMES, listed, listSays, partsIn, partsOf, STANDARD, type BoneList, type ListName } from "@/lib/labs/dissection/bones";
import { REGIONS } from "@/lib/labs/dissection/regions";

// A drawing for Nic to look at: where a teacher picks the class's bone list.
// It's made of the app's own parts and the labs' own names, and saves nothing.

const SETS = REGIONS.filter((r) => r.set), PLACE: Record<string, string> = { "skull-bones": "Skull", "trunk-bones": "Spine and chest", "arm-bones": "Shoulder, arm and hand", "leg-bones": "Hip, leg and foot" };
const ORDER = ["skull-bones", "trunk-bones", "arm-bones", "leg-bones"].map((id) => SETS.find((r) => r.id === id)!);
const count = (l: BoneList) => ORDER.map((r) => listed(r, l)).reduce((n, r) => ({ bones: n.bones + bonesIn(r).length, parts: n.parts + partsIn(r).length }), { bones: 0, parts: 0 });
const plain = (list: ListName): BoneList => ({ ...STANDARD, list });
const ABOUT: Record<ListName, string> = { essentials: "The major bones, and the few parts everyone should know.", standard: "A full list for a high school class.", extended: "For an advanced class: every marking, and each wrist bone by name." };
const idsOn = (l: BoneList) => new Set(ORDER.flatMap((r) => { const x = listed(r, l); return [...x.set!, ...partsOf(x)].map((y) => y.id); }));

/** Ticks or unticks one name. */
function toggle(l: BoneList, id: string, on: boolean): BoneList {
  const bone = ORDER.flatMap((r) => r.set!).find((b) => b.id === id), mine = (x: string) => x === id || (!!bone && bone.parts.some((p) => p.id === x)), base = idsOn(plain(l.list)).has(id);
  if (on) return { ...l, drop: l.drop.filter((x) => x !== id), add: base && !l.drop.some((d) => id.startsWith(`${d} `)) ? l.add : [...l.add, id] };
  return { ...l, add: l.add.filter((x) => !mine(x)), drop: base ? [...l.drop.filter((x) => !mine(x)), id] : l.drop };
}

function Lists({ value, onChange }: { value: BoneList; onChange: (l: BoneList) => void }) {
  return (
    <fieldset>
      <legend className="font-semibold text-navy">How many names do students learn?</legend>
      <div className="mt-2 grid gap-2">
        {LIST_NAMES.map((l) => { const n = count(plain(l)); return (
          <label key={l} className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 ${value.list === l ? "border-navy bg-slate-50" : "border-slate-300 bg-white"}`}>
            <input type="radio" name="list" className="mt-0.5 size-5 shrink-0" checked={value.list === l} onChange={() => onChange(plain(l))} />
            <span className="min-w-0">
              <b className="text-navy">{LIST_CALLED[l]}</b><span className="text-slate-700">: {n.bones} bones and {n.parts} parts</span>
              <span className="block text-sm text-slate-600">{ABOUT[l]}</span>
            </span>
          </label>
        ); })}
      </div>
    </fieldset>
  );
}

function Names({ value, onChange }: { value: BoneList; onChange: (l: BoneList) => void }) {
  const on = idsOn(value), box = "flex min-h-9 items-start gap-3 py-1";
  return (
    <div className="mt-4">
      <h3 className="font-semibold text-navy">Add or drop single names</h3>
      <p className="text-sm text-slate-600">Dropping a bone drops its parts too.</p>
      <div className="mt-2 grid gap-2">
        {ORDER.map((r) => { const x = listed(r, value), n = bonesIn(x).length + partsIn(x).length; return (
          <details key={r.id} className="rounded-xl border border-slate-300">
            <summary className="cursor-pointer px-3 py-2.5 font-semibold text-slate-900">{PLACE[r.id]} <span className="font-normal text-slate-600">({n} {n === 1 ? "name" : "names"})</span></summary>
            <ul className="border-t border-slate-300 px-3 py-2">
              {r.set!.map((b) => (
                <li key={b.id}>
                  <label className={box}><input type="checkbox" className="mt-0.5 size-5 shrink-0" checked={on.has(b.id)} onChange={(e) => onChange(toggle(value, b.id, e.target.checked))} /><b className="text-slate-900">{b.name}</b></label>
                  {b.parts.length > 0 && <ul className="pl-8 sm:columns-2">{b.parts.map((p) => (
                    <li key={p.id} className="break-inside-avoid"><label className={`${box} text-sm`}><input type="checkbox" className="size-5 shrink-0" checked={on.has(p.id)} onChange={(e) => onChange(toggle(value, p.id, e.target.checked))} /><span>{p.name}{p.id === "tarsals cuneiforms" && " (all three as one)"}</span></label></li>
                  ))}</ul>}
                </li>
              ))}
            </ul>
          </details>
        ); })}
      </div>
    </div>
  );
}

const WORK = [["Lab", "Bones: the skull"], ["Lab", "Bones: the spine and chest"], ["Lab", "Bones: the shoulder and arm"], ["Lab", "Bones: the hip and leg"], ["Practice", "Name the bones and their parts"], ["Test", "Unit 2 test"]];

function Drawing() {
  const [list, setList] = useState<BoneList | null>(null), [open, setOpen] = useState<"add" | "change" | null>(null), [draft, setDraft] = useState<BoneList>(STANDARD);
  const start = (what: "add" | "change") => { setDraft(list ?? STANDARD); setOpen(what); }, n = count(draft), all = list && count(list);
  const cancel = <button type="button" className={secondaryButtonClass} onClick={() => setOpen(null)}>Cancel</button>;
  return (
    <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
      <p className="rounded-xl bg-amber-50 px-4 py-3 text-amber-900">This is a drawing of a part that isn’t built yet. The buttons work so you can try it, but nothing is saved.</p>
      <h1 className="mt-6 text-2xl font-bold text-navy">{list ? "Later: at the top of the unit" : "First: when you add Unit 2 from the library"}</h1>
      <p className="mt-1 text-slate-700">{list ? "The list stays in sight, and Change opens it again. It’s one list for the class, for all its periods." : "You’re asked once. Standard is already picked, so you can just choose Add."}</p>
      {!list ? (
        <section className="panel mt-4 flex flex-wrap items-center gap-4 p-4">
          <div className="min-w-0 flex-1"><h2 className="text-lg font-bold text-navy">Unit 2: Bones and joints</h2><p className="text-sm text-slate-600">4 labs, practice and a test</p></div>
          <button type="button" className={primaryButtonClass} onClick={() => start("add")}>Add to a class</button>
        </section>
      ) : (
        <>
          <section className="panel mt-4 overflow-hidden">
            <h2 className="px-4 pt-4 text-lg font-bold text-navy">Unit 2: Bones and joints</h2>
            <div className="mx-4 mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-slate-100 px-4 py-2.5">
              <p className="min-w-0 flex-1"><b className="text-navy">Bone list:</b> {listSays(list)} <span className="text-slate-600">({all!.bones} bones and {all!.parts} parts)</span></p>
              <button type="button" className={smallSecondaryButtonClass} onClick={() => start("change")}>Change</button>
            </div>
            <ul className="mt-3 divide-y divide-slate-300 border-t border-slate-300">{WORK.map(([k, name]) => <li key={name} className="flex gap-4 px-4 py-3"><span className="w-20 shrink-0 text-sm text-slate-600">{k}</span><span className="font-semibold text-slate-900">{name}</span></li>)}</ul>
          </section>
          <button type="button" className={`${smallSecondaryButtonClass} mt-4`} onClick={() => setList(null)}>Start the drawing over</button>
        </>
      )}
      {open && (
        <PopUp title={open === "add" ? "Add “Unit 2: Bones and joints”" : "Change the bone list"} size="form" onClose={() => setOpen(null)} strip={<>{cancel}<button type="button" className={primaryButtonClass} disabled={n.bones === 0} onClick={() => { setList(draft); setOpen(null); }}>{open === "add" ? "Add" : "Save"}</button></>}>
          {open === "add" && <p className="mb-4 text-slate-700">Adding to <b className="text-navy">Anatomy and Physiology</b>. You can change the list later.</p>}
          <Lists value={draft} onChange={setDraft} />
          <p className="mt-3 text-slate-900" role="status"><b>{listSays(draft)}:</b> {n.bones === 0 ? "nothing is left on it. Tick at least one bone." : `${n.bones} bones and ${n.parts} parts.`}</p>
          {open === "change" && <p className="mt-1 text-sm text-slate-600">Labs students have started or handed in keep the list they had. New work uses the new one.</p>}
          <Names value={draft} onChange={setDraft} />
        </PopUp>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Drawing />);
