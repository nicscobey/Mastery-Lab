import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ObservedStudentHome } from "@/app/ui/observers/observer-home";
import { PageSkeleton } from "@/app/ui/page-top";
import { observedPath } from "@/lib/paths";

export const metadata: Metadata = { title: "Home" };

// An observer's Home with this student on screen (docs/observers-design.md).
// Anyone not linked to them gets "not found", the same as an id that doesn't exist.
export default function ObservedStudentPage({ params, searchParams }: PageProps<"/family/[studentId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ studentId }, { tab }]) => {
          // The tabs this page had until August 2027.
          if (tab === "skills") redirect(observedPath(studentId, "skills"));
          if (tab === "coming" || tab === "last-week") redirect(observedPath(studentId, "coming-up"));
          return <ObservedStudentHome key={studentId} studentId={studentId} />;
        })}
      </Suspense>
    </main>
  );
}
