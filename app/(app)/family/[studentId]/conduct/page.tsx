import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/app/ui/page-top";
import { ObservedRecordPage } from "@/app/ui/record/pages";

export const metadata: Metadata = { title: "Conduct reports" };

export default function ObservedConductPage({ params, searchParams }: PageProps<"/family/[studentId]/conduct">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {params.then(({ studentId }) => (
          <ObservedRecordPage studentId={studentId} kind="conduct" search={searchParams} />
        ))}
      </Suspense>
    </main>
  );
}
