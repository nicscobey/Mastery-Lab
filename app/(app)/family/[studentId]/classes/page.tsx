import type { Metadata } from "next";
import { Suspense } from "react";
import { ObservedClasses } from "@/app/ui/observed-classes";
import { ObservedSubPage } from "@/app/ui/observers/observed-page";
import { PageSkeleton } from "@/app/ui/page-top";
import { getObservedGrades } from "@/lib/class-grade-data";
import { firstNameOf, whose } from "@/lib/class-overview";
import { getObservedWork, type FamilyClass } from "@/lib/family";
import { missingWork } from "@/lib/observer-home";

export const metadata: Metadata = { title: "Classes" };

/** Every class of the student on screen, each with its grade. */
export default function ObservedClassesPage({ params }: PageProps<"/family/[studentId]/classes">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {params.then(({ studentId }) => (
          <ObservedSubPage studentId={studentId} page="classes" title={(v) => `${whose(v.name)} classes`} say="The grades and missing work in each class. You can look, not change anything.">
            {(v) => (
              <>
                <section className="panel overflow-hidden" aria-label="Classes">
                  <Classes studentId={studentId} classes={v.classes} />
                </section>
                <p className="text-sm text-slate-600">A score shows here as soon as {firstNameOf(v.name)} can see it, never before.</p>
              </>
            )}
          </ObservedSubPage>
        ))}
      </Suspense>
    </main>
  );
}

async function Classes({ studentId, classes }: { studentId: string; classes: FamilyClass[] }) {
  const [{ grades }, work] = await Promise.all([getObservedGrades(studentId), getObservedWork(studentId)]);
  return <ObservedClasses studentId={studentId} classes={classes} grades={grades} missing={missingWork(classes, work, grades)} now={new Date().getTime()} />;
}
