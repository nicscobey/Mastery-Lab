import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/app/ui/page-top";
import { MyRecordPage } from "@/app/ui/record/pages";

export const metadata: Metadata = { title: "Conduct reports" };

/** The student's own; "not found" for anyone without records. */
export default function MyConductPage({ searchParams }: PageProps<"/conduct">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <MyRecordPage kind="conduct" search={searchParams} />
      </Suspense>
    </main>
  );
}
