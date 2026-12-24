import type { Metadata } from "next";
import { Suspense } from "react";
import { ObserverHome } from "@/app/ui/observers/observer-home";
import { PageSkeleton } from "@/app/ui/page-top";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Students" };

// "Students" in the menu of someone who is also a teacher or a student: the
// same Home an observer has (docs/observers-design.md).
export default function FamilyPage() {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <Family />
      </Suspense>
    </main>
  );
}

async function Family() {
  await requireUser();
  return <ObserverHome />;
}
