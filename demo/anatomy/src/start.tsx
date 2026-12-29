import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import DissectionLab from "@/app/ui/labs/dissection/dissection-lab";
import { DISSECTIONS, regionIdOf } from "@/lib/labs/dissection/labs";
import { stepsOf } from "@/lib/labs/dissection/region";
import { regionOn } from "@/lib/labs/dissection/regions";
import { App, MODES } from "./main";
import { goTo, useWhere } from "./stand-ins/navigation";

// The demo's start page. The dissection labs it opens are the app's own
// (app/ui/labs/dissection), as a teacher's Preview: nothing is saved.

const BONES = DISSECTIONS.filter((l) => regionOn("male", regionIdOf(l.id)).set), MUSCLES = DISSECTIONS.filter((l) => !BONES.includes(l));
const PREVIEW = { devTools: false, preview: true, saves: false } as const;
const card = "rounded-xl border-[1.5px] border-[#2c5a73] bg-[#0b1a28] p-4";
const go = "inline-flex min-h-11 items-center rounded-lg border-[1.5px] px-4 text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4fd2ff]";

function Labs({ title, labs, isNew }: { title: string; labs: typeof DISSECTIONS; isNew?: boolean }) {
  return (
    <section className="mt-8">
      <h2 className="text-lg font-bold text-white">{title}{isNew && <span className="ml-2 rounded-md bg-[#ffc24a] px-2 py-0.5 align-middle text-xs font-bold text-[#1a1204]">New</span>}</h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {labs.map((l) => {
          const r = regionOn("male", regionIdOf(l.id)), n = stepsOf(r).length;
          return (
            <li key={l.id} className={card}>
              <h3 className="font-semibold text-white">{l.name}</h3>
              <p className="mt-1 text-[15px]">{r.set ? `${n} bones to pick up, their key parts, quick checks, practice and a scored practical.` : `${n} layers to peel, ${r.muscles.length} muscles, practice and a scored practical.`}</p>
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
function Start() {
  return (
    <main className="min-h-full bg-[#05090f] px-5 py-8 text-[#dcf0f8]">
      <div className="mx-auto max-w-3xl">
        <h1 className="text-2xl font-bold text-white">Virtual anatomy lab</h1>
        <p className="mt-2 text-[15px]">These are the labs as students will see them. Nothing you do here is saved, so a reload starts over. Use Leave in a lab’s Menu to come back to this page.</p>
        <Labs title="Bones" labs={BONES} isNew />
        <Labs title="Muscles" labs={MUSCLES} />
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
  useEffect(() => { window.scrollTo(0, 0); }, [at]);
  if (lab) return <div className="h-dvh bg-[#05090f]"><DissectionLab key={lab.id} labId={lab.id} title={lab.name} access={PREVIEW} /></div>;
  return idea ? <App /> : <Start />;
}
createRoot(document.getElementById("root")!).render(<Demo />);
