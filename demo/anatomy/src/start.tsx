import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import DissectionLab from "@/app/ui/labs/dissection/dissection-lab";
import { DISSECTIONS, regionIdOf } from "@/lib/labs/dissection/labs";
import { bonesIn, countOf, LIST_CALLED, LIST_NAMES, partsIn, STANDARD, type ListName } from "@/lib/labs/dissection/bones";
import { stepsOf } from "@/lib/labs/dissection/region";
import { regionOn } from "@/lib/labs/dissection/regions";
import { App, MODES } from "./main";
import { goTo, useWhere } from "./stand-ins/navigation";

// The demo's start page. The dissection labs it opens are the app's own
// (app/ui/labs/dissection), as a teacher's Preview: nothing is saved.

const BONES = DISSECTIONS.filter((l) => regionOn("male", regionIdOf(l.id), null).set), MUSCLES = DISSECTIONS.filter((l) => !BONES.includes(l));
const PREVIEW = { devTools: false, preview: true, saves: false, me: null } as const;
const card = "rounded-xl border-[1.5px] border-[#2c5a73] bg-[#0b1a28] p-4";
const go = "inline-flex min-h-11 items-center rounded-lg border-[1.5px] px-4 text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4fd2ff]";

const SAYS: Record<ListName, string> = { essentials: "30 bones and 22 key parts", standard: "45 bones and 56 key parts", extended: "55 bones and 81 key parts" };
function Labs({ title, labs, list, children }: { title: string; labs: typeof DISSECTIONS; list: ListName; children?: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-lg font-bold text-white">{title}</h2>
      {children}
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {labs.map((l) => {
          const r = regionOn("male", regionIdOf(l.id), { ...STANDARD, list }), n = stepsOf(r).length;
          return (
            <li key={l.id} className={card}>
              <h3 className="font-semibold text-white">{l.name}</h3>
              <p className="mt-1 text-[15px]">{r.set ? `${bonesIn(r).length} bones and ${countOf(partsIn(r))} to learn, with quick checks, practice and a scored practical.` : `${n} layers to peel, ${r.muscles.length} muscles, practice and a scored practical.`}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={`${go} border-[#4fd2ff] bg-[#0b6ea6] text-white`} onClick={() => goTo(`lab/${l.id}?mode=guided`)}>Start<span className="sr-only">: {l.name}</span></button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
function Start({ list, onList }: { list: ListName; onList: (l: ListName) => void }) {
  return (
    <main className="min-h-full bg-[#05090f] px-5 py-8 text-[#dcf0f8]">
      <div className="mx-auto max-w-3xl">
        <h1 className="text-2xl font-bold text-white">Virtual anatomy lab</h1>
        <p className="mt-2 text-[15px]">These are the labs as students will see them. Nothing you do here is saved, so a reload starts over. Use Leave in a lab’s Menu to come back to this page.</p>
        <Labs title="Bones" labs={BONES} list={list}>
          <fieldset className="mt-3">
            <legend className="text-[15px]">Bone list <span className="ml-1 rounded-md bg-[#ffc24a] px-2 py-0.5 text-xs font-bold text-[#1a1204]">New</span></legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">{LIST_NAMES.map((l) => (
              <label key={l} className={`cursor-pointer rounded-xl border-[1.5px] p-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#4fd2ff] ${l === list ? "border-[#4fd2ff] bg-[#0f3850]" : "border-[#2c5a73] bg-[#0b1a28]"}`}>
                <input type="radio" name="list" className="mr-2 accent-[#4fd2ff]" checked={l === list} onChange={() => onList(l)} /><span className="font-semibold text-white">{LIST_CALLED[l]}</span>
                <span className="mt-0.5 block text-sm">{SAYS[l]}</span>
              </label>
            ))}</div>
          </fieldset>
        </Labs>
        <Labs title="Muscles" labs={MUSCLES} list={list} />
        <section className="mt-8">
          <h2 className="text-lg font-bold text-white">Ideas, not built yet</h2>
          <div className="mt-3 flex flex-wrap gap-2">{MODES.map((m) => <button key={m.id} type="button" className={`${go} border-[#4f93b3] text-[#dcf0f8] hover:bg-[#153047]`} onClick={() => goTo(m.id)}>{m.name}</button>)}</div>
        </section>
      </div>
    </main>
  );
}
function Demo() {
  const at = useWhere().split("?")[0], lab = DISSECTIONS.find((l) => at === `lab/${l.id}`), idea = MODES.some((m) => m.id === at);
  const [list, setList] = useState<ListName>("standard");
  useEffect(() => { window.scrollTo(0, 0); }, [at]);
  if (lab) return <div className="h-dvh bg-[#05090f]"><DissectionLab key={lab.id} labId={lab.id} title={lab.name} access={PREVIEW} list={{ ...STANDARD, list }} /></div>;
  return idea ? <App /> : <Start list={list} onList={setList} />;
}
createRoot(document.getElementById("root")!).render(<Demo />);
