import { PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Labs",
};

// There is no Labs page any more, only old links to it. Teachers add labs from
// a class (phase 7, decision 12); students do the labs their teacher assigns,
// from Home and their class (docs/review/units-drag-labs.md).
export default function LabsPage() {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <Labs />
      </Suspense>
    </main>
  );
}

async function Labs(): Promise<null> {
  const user = await requireUser();
  redirect(user.isTeacher ? "/classes?choose=lab" : "/classes");
}
