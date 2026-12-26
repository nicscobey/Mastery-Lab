import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { FirstVersionLoader } from "@/app/ui/labs/first-version-loader";
import { DensityLoader } from "@/app/ui/labs/density/density-loader";
import { TitrationLoader } from "@/app/ui/labs/titration/titration-loader";
import { labAccess } from "@/lib/labs/access";
import { isAssigned } from "@/lib/labs/assigned";
import { isFirstVersion } from "@/lib/labs/first-versions";
import { getLab, labPageHref } from "@/lib/labs/registry";

export const metadata: Metadata = {
  title: "Lab",
};

// The lab itself (full screen): titration, or the density lab
// (while that one is Coming soon: only a teacher's Preview, or in development),
// or a first version (lib/labs/first-versions.ts: only a teacher's Preview).
// The lab page (/labs/[labId]) links here with ?mode=guided|free, and
// ?new=1 for "Start a new attempt instead". The test tools (?dev=1) are for
// development builds and a teacher's Preview (?preview=1): lib/labs/access.ts.
// Exactly one screen tall (fits 1280×800).
export default function LabRunPage({ params, searchParams }: PageProps<"/labs/[labId]/lab">) {
  return (
    <main className="flex h-dvh flex-col px-4 pb-4 sm:px-6 lg:px-10">
      <Suspense fallback={<div className="min-h-0 flex-1 rounded-xl border border-slate-200 bg-slate-900" aria-busy="true" />}>
        {Promise.all([params, searchParams, labAccess(searchParams)]).then(async ([{ labId }, query, access]) => {
          const lab = getLab(labId);
          // A student needs an assignment open to them, whatever address they typed.
          if (access.saves && lab?.status === "available") {
            const id = typeof query.assignment === "string" ? query.assignment : null;
            if (query.mode !== "guided" || !id || !(await isAssigned(labId, id))) redirect(labPageHref(labId, id));
          }
          if (labId === "density" && lab && (lab.status === "available" || access.devTools)) {
            return (
              <>
                <PageTop className="mb-4 py-3">
                  <h1 className="page-title">{lab.name}</h1>
                </PageTop>
                <DensityLoader access={access} />
              </>
            );
          }
          if (isFirstVersion(labId) && lab && access.preview) {
            return (
              <>
                <PageTop className="mb-4 py-3">
                  <h1 className="page-title">{lab.name}</h1>
                </PageTop>
                <FirstVersionLoader id={labId} mode={query.mode === "guided" ? "guided" : query.mode === "free" ? "free_play" : null} />
              </>
            );
          }
          if (labId !== "titration" || lab?.status !== "available") notFound();
          return (
            <>
              <PageTop className="mb-4 py-3">
                  <h1 className="page-title">{lab.name}</h1>
                </PageTop>
              <TitrationLoader access={access} />
            </>
          );
        })}
      </Suspense>
    </main>
  );
}
