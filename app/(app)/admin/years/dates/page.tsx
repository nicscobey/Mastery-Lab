import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminSemestersSection } from "@/app/ui/admin-semesters";
import { requireAdmin } from "@/app/ui/admin-top";
import { PageSkeleton, PageTop, backLinkClass } from "@/app/ui/page-top";
import { getAdminGrading } from "@/lib/letters-data";
import { formatSchoolYear, normalizeSchoolYear } from "@/lib/school-year";
import { getYearClasses } from "@/lib/school-years-data";
import { getAdminTerms } from "@/lib/semester-data";

export const metadata: Metadata = {
  title: "Admin: Dates",
};

/** A year's semester dates, classes with their own, and how semester grades work. ?year= another year. */
export default function AdminDatesPage({ searchParams }: PageProps<"/admin/years/dates">) {
  return (
    <main data-testid="admin-page" className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>{searchParams.then((q) => <Dates asked={typeof q.year === "string" ? normalizeSchoolYear(q.year) : null} />)}</Suspense>
    </main>
  );
}

async function Dates({ asked }: { asked: string | null }) {
  await requireAdmin();
  const [terms, classes, grading] = await Promise.all([getAdminTerms(asked), getYearClasses(asked), getAdminGrading()]);
  const known = new Map(grading.classes.map((c) => [c.id, c]));
  return (
    <>
      <PageTop>
        <Link href="/admin/years" className={backLinkClass}>
          ← School years
        </Link>
        <h1 className="page-title">Dates for {formatSchoolYear(terms.schoolYear)}</h1>
      </PageTop>
      <div className="max-w-4xl">
        <AdminSemestersSection
          terms={terms}
          classes={classes.map((c) => known.get(c.id) ?? { id: c.id, name: c.name, teacher: c.teacher, students: c.students, letters: true, own: false, settings: {}, draft: null })}
        />
      </div>
    </>
  );
}
