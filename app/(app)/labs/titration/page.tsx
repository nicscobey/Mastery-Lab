import type { Metadata } from "next";
import { Suspense } from "react";
import { TitrationBench } from "@/app/ui/labs/titration-bench";
import { labAccess } from "@/lib/labs/access";

export const metadata: Metadata = {
  title: "Titration Lab",
};

// Salty's titration lab (docs/titration-lab.md). Inside the signed-in layout;
// the proxy sends signed-out visitors to /login. Not in the navigation yet.
// The page is exactly one screen tall so the bench fits at 1280×800 without
// scrolling; the scene scales to the space left.
export default function TitrationLabPage({ searchParams }: PageProps<"/labs/titration">) {
  return (
    <main className="flex h-dvh flex-col px-4 py-4 sm:px-6 lg:px-8">
      <h1 className="mb-3 text-xl font-semibold tracking-tight text-slate-900">Titration Lab</h1>
      {/* useSearchParams (?dev=1) and the session (who may use the test panel) need a Suspense boundary. */}
      <Suspense fallback={<div className="min-h-0 flex-1 rounded-xl border border-slate-200 bg-white" aria-busy="true" />}>
        {labAccess(searchParams).then((access) => (
          <TitrationBench devTools={access.devTools} />
        ))}
      </Suspense>
    </main>
  );
}
