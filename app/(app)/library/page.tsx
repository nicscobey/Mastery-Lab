import type { Metadata } from "next";
import { Suspense } from "react";
import { Library } from "@/app/ui/library/library";
import { PageSkeleton, PageTop } from "@/app/ui/page-top";
import { requireTeacher } from "@/lib/auth";
import { LIBRARY } from "@/lib/library/items";
import { getLibraryClasses } from "@/lib/library-data";

export const metadata: Metadata = {
  title: "Library",
};

// The library (docs/library-design.md): STEMwise's lessons, labs, practice, checks and tests, for
// teachers only. A search page, not a list of units: units are each teacher's.
export default function LibraryPage() {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <LibraryHome />
      </Suspense>
    </main>
  );
}

async function LibraryHome() {
  const user = await requireTeacher();
  const classes = await getLibraryClasses(user.id);
  return (
    <>
      <PageTop>
        <h1 className="page-title">Library</h1>
        <p className="mt-1 text-sm text-slate-600">Lessons, labs, practice, short checks and test drafts to teach with. Nothing reaches students until you add it to a class and assign it.</p>
      </PageTop>
      <Library items={LIBRARY} classes={classes} />
    </>
  );
}
