import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PrintNow } from "@/app/ui/print-now";
import { OverPage } from "@/app/ui/over-page";
import { requireTeacher } from "@/lib/auth";
import { getGroupsToPrint } from "@/lib/groups-data";

export const metadata: Metadata = {
  title: "Print a seating list",
};

// One period's groups on paper, to hang up or read out. Only names: nothing
// about levels or who is kept apart.
export default function PrintGroupsPage({ params }: PageProps<"/print/groups/[setId]/[periodId]">) {
  return <Suspense fallback={<p className="p-8 text-sm text-slate-500">Getting the page ready…</p>}>{params.then(({ setId, periodId }) => <Paper setId={setId} periodId={periodId} />)}</Suspense>;
}

async function Paper({ setId, periodId }: { setId: string; periodId: string }) {
  await requireTeacher();
  const found = await getGroupsToPrint(setId, periodId);
  // A list only the teacher sees is never printed for the room.
  if (!found || found.set.kind === "list") notFound();
  const { set, students, course, period } = found;
  const name = new Map(students.map((k) => [k.id, k.name]));
  const cards = [...set.groups.map((g) => ({ key: g.id!, title: g.name, ids: g.students })), ...(set.left.length > 0 ? [{ key: "left", title: "Not in a group", ids: set.left }] : [])];
  return (
    <>
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-6 py-3 print:hidden">
        <p className="min-w-0 flex-1 text-sm text-slate-700">
          <span className="font-semibold text-slate-900">{set.name}</span>, {period}
        </p>
        <PrintNow label="Print or save as PDF" />
        <OverPage />
      </div>
      <main className="mx-auto max-w-[8in] px-6 py-8 text-black print:max-w-none print:p-0">
        <div className="flex flex-wrap items-end justify-between gap-x-6 border-b border-black pb-2">
          <h1 className="text-2xl font-bold">{set.name}</h1>
          <p>
            {course}, {period}
          </p>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 print:grid-cols-3">
          {cards.map((c) => (
            <section key={c.key} className="break-inside-avoid border border-black p-3">
              <h2 className="text-lg font-bold">{c.title}</h2>
              <ul className="mt-1 space-y-0.5">
                {c.ids.map((id) => (
                  <li key={id}>{name.get(id)}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </main>
    </>
  );
}
