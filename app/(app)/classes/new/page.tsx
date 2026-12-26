import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { NewClassForm } from "@/app/ui/new-class-form";
import { PageSkeleton, PageTop, backLinkClass } from "@/app/ui/page-top";
import { requireTeacher } from "@/lib/auth";
import { yearAfter } from "@/lib/school-years";
import { formatSchoolYear, schoolYearFor } from "@/lib/school-year";

export const metadata: Metadata = { title: "New class" };

// Classes are made in Admin (docs/school-years-design.md §4), unless the
// school lets teachers make their own too (docs/many-schools-design.md §6).
// Otherwise an old link opens My Classes, which says who to ask.
export default function NewClassPage() {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <NewClass />
      </Suspense>
    </main>
  );
}

async function NewClass() {
  const user = await requireTeacher();
  if (user.isAdmin) redirect("/admin/classes/new");
  if (!user.teachersMakeClasses) redirect("/classes");
  const now = schoolYearFor(new Date());
  return (
    <>
      <PageTop>
        <Link href="/classes" className={backLinkClass}>
          ← My Classes
        </Link>
        <h1 className="page-title">New class</h1>
      </PageTop>
      <NewClassForm years={[now, yearAfter(now)].map((y) => [y, formatSchoolYear(y)])} />
    </>
  );
}
