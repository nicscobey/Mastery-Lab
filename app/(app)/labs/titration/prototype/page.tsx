import type { Metadata } from "next";
import { Suspense } from "react";
import { PrototypeLoader } from "@/app/ui/labs/3d/prototype-loader";
import { labAccess } from "@/lib/labs/access";

export const metadata: Metadata = {
  title: "Titration Lab (3D prototype)",
};

// 3D prototype of the titration bench, to judge visual quality. The 2D bench
// at /labs/titration is unchanged. Exactly one screen tall (fits 1280×800).
// The test tools (?dev=1) are for development builds and a teacher's Preview
// (?preview=1) only: lib/labs/access.ts.
export default function TitrationPrototypePage({ searchParams }: PageProps<"/labs/titration/prototype">) {
  return (
    <main className="flex h-dvh flex-col px-4 py-4 sm:px-6 lg:px-8">
      <h1 className="mb-3 text-xl font-semibold tracking-tight text-slate-900">Titration Lab: 3D prototype</h1>
      <Suspense fallback={<div className="min-h-0 flex-1 rounded-xl border border-slate-200 bg-slate-900" aria-busy="true" />}>
        {labAccess(searchParams).then((access) => (
          <PrototypeLoader access={access} />
        ))}
      </Suspense>
    </main>
  );
}
