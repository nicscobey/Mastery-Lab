import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { YearMenu } from "@/app/ui/admin-meets";
import { NewClassesTable } from "@/app/ui/admin-new-classes";
import { requireAdmin } from "@/app/ui/admin-top";
import { PageSkeleton, PageTop, backLinkClass } from "@/app/ui/page-top";
import { normalizeSchoolYear } from "@/lib/school-year";
import { meetsValue, yearAfter, yearLabel } from "@/lib/school-years";
import { getPlannedClasses, getSchoolYears, getTeachers } from "@/lib/school-years-data";

export const metadata: Metadata = {
  title: "Admin: New classes",
};

export default function NewClassesPage({ searchParams }: PageProps<"/admin/classes/new">) {
  return (
    <main data-testid="admin-page" className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>{searchParams.then((q) => <NewClasses asked={typeof q.year === "string" ? normalizeSchoolYear(q.year) : null} />)}</Suspense>
    </main>
  );
}

async function NewClasses({ asked }: { asked: string | null }) {
  const user = await requireAdmin();
  const { current, years } = await getSchoolYears();
  // This year or next: the others are over, or too far off.
  const choices = [current, yearAfter(current)].map((year) => years.find((y) => y.year === year) ?? { year, closedAt: null, terms: "semesters" as const }).filter((y) => !y.closedAt);
  const found = choices.find((y) => y.year === asked) ?? choices[0];
  if (!found) return null;
  const [teachers, list] = await Promise.all([getTeachers(), getPlannedClasses(found.year, true)]);
  return (
    <>
      <PageTop>
        <Link href={`/admin/classes?year=${found.year}`} className={backLinkClass}>
          ← Classes
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="page-title">New classes</h1>
          <YearMenu years={choices.map((y) => [y.year, yearLabel(y, current)])} year={found.year} path="/admin/classes/new" />
        </div>
      </PageTop>
      <p className="mb-4 text-sm">{user.teachersMakeClasses ? "Teachers here can also make their own." : "Only admins can make classes."} A teacher sees a class on their Home as soon as you add them to it, and fills it themselves.</p>
      <NewClassesTable
        key={found.year}
        year={found.year}
        teachers={teachers}
        quarters={found.terms === "quarters"}
        checking={list.length > 0}
        start={list.map((c) => ({ name: c.name, teacherId: c.teacherId && teachers.some((t) => t.id === c.teacherId) ? c.teacherId : "", periods: c.periods, meets: meetsValue(c), subject: c.subject }))}
      />
    </>
  );
}
