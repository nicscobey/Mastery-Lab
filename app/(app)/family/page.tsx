import type { Metadata } from "next";
import { Suspense } from "react";
import { ParentHome } from "@/app/ui/parent-home";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Family",
};

// Anyone signed in can link a student here with a family code; once linked,
// it's their Family page (docs/roles-design.md §3).
export default function FamilyPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<div aria-busy="true" aria-label="Loading Family" className="h-64 rounded-xl border border-slate-300 bg-white" />}>
        <Family />
      </Suspense>
    </main>
  );
}

async function Family() {
  await requireUser();
  return <ParentHome />;
}
