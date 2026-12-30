import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PrintNow } from "@/app/ui/print-now";
import { OverPage } from "@/app/ui/over-page";
import { requireTeacher } from "@/lib/auth";
import { getRubricToPrint } from "@/lib/rubric-data";
import { plainNumber, rubricLine, span } from "@/lib/rubric";

export const metadata: Metadata = {
  title: "Print a rubric",
};

// One rubric on paper: to hand out, or to score by hand.
export default function PrintRubricPage({ params }: PageProps<"/print/rubrics/[rubricId]">) {
  return <Suspense fallback={<p className="p-8 text-sm text-slate-500">Getting the page ready…</p>}>{params.then(({ rubricId }) => <Paper rubricId={rubricId} />)}</Suspense>;
}

async function Paper({ rubricId }: { rubricId: string }) {
  await requireTeacher();
  const rubric = await getRubricToPrint(rubricId);
  if (!rubric) notFound();
  const scored = rubric.scoring === "points";
  return (
    <>
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-6 py-3 print:hidden">
        <p className="min-w-0 flex-1 text-sm text-slate-700">
          <span className="font-semibold text-slate-900">{rubric.name}</span>: {rubricLine(rubric)}
        </p>
        <PrintNow label="Print or save as PDF" />
        <OverPage />
      </div>
      <main className="mx-auto max-w-[10in] px-6 py-8 text-black print:max-w-none print:p-0">
        <div className="flex items-end justify-between gap-6 border-b border-black pb-2">
          <h1 className="text-xl font-bold">{rubric.name}</h1>
          <p className="text-sm">Name: ______________________________</p>
        </div>
        <div className="mt-4 space-y-3">
          {rubric.rows.map((row, i) => (
            <section key={i} className="break-inside-avoid border border-black text-sm">
              <h2 className="flex items-baseline justify-between gap-4 border-b border-black px-3 py-1.5">
                <span className="font-bold">{row.title}</span>
                {scored && row.kind !== "note" && <span className="shrink-0">____ of {plainNumber(row.points)}</span>}
              </h2>
              {row.desc && <p className="px-3 py-1.5 whitespace-pre-line">{row.desc}</p>}
              {row.kind === "levels" ? (
                <div className="flex divide-x divide-black border-t border-black first:border-t-0">
                  {(rubric.order === "low" ? row.levels.toReversed() : row.levels).map((l, j) => (
                    <div key={j} className="min-w-0 flex-1 px-3 py-1.5">
                      <p className="font-semibold">
                        {l.name} {scored && <span className="font-normal">({span(l)})</span>}
                      </p>
                      <p className="whitespace-pre-line">{l.desc}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="h-14" />
              )}
            </section>
          ))}
        </div>
      </main>
    </>
  );
}
