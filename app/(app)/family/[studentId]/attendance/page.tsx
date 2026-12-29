import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/app/ui/page-top";
import { ObservedRecordPage } from "@/app/ui/record/pages";

export const metadata: Metadata = { title: "Attendance" };

export default function ObservedAttendancePage({ params, searchParams }: PageProps<"/family/[studentId]/attendance">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {params.then(({ studentId }) => (
          <ObservedRecordPage studentId={studentId} kind="attendance" search={searchParams} />
        ))}
      </Suspense>
    </main>
  );
}
