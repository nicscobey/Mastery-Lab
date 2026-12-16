import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DensityLoader } from "@/app/ui/labs/density/density-loader";
import { TitrationLoader } from "@/app/ui/labs/titration/titration-loader";
import { labAccess } from "@/lib/labs/access";
import { getLab } from "@/lib/labs/registry";

export const metadata: Metadata = {
  title: "Lab",
};

// The lab itself (full screen): titration, or the density lab
// (while that one is Coming soon: only a teacher's Preview, or in development).
// The lab page (/labs/[labId]) links here with ?mode=guided|free, and
// ?new=1 for "Start a new attempt instead". The test tools (?dev=1) are for
// development builds and a teacher's Preview (?preview=1): lib/labs/access.ts.
// Exactly one screen tall (fits 1280×800).
export default function LabRunPage({ params, searchParams }: PageProps<"/labs/[labId]/lab">) {
  return (
    <main className="flex h-dvh flex-col px-4 py-4 sm:px-6 lg:px-8">
      <Suspense fallback={<div className="min-h-0 flex-1 rounded-xl border border-slate-200 bg-slate-900" aria-busy="true" />}>
        {Promise.all([params, labAccess(searchParams)]).then(([{ labId }, access]) => {
          const lab = getLab(labId);
          if (labId === "density" && lab && (lab.status === "available" || access.devTools)) {
            return (
              <>
                <h1 className="mb-3 text-xl font-semibold tracking-tight text-slate-900">{lab.name}</h1>
                <DensityLoader access={access} />
              </>
            );
          }
          if (labId !== "titration" || lab?.status !== "available") notFound();
          return (
            <>
              <h1 className="mb-3 text-xl font-semibold tracking-tight text-slate-900">{lab.name}</h1>
              <TitrationLoader access={access} />
            </>
          );
        })}
      </Suspense>
    </main>
  );
}
