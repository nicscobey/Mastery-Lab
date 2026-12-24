import type { Metadata } from "next";
import Link from "next/link";
import { YearMenu } from "@/app/ui/admin-meets";
import { AdminPageFrame, requireAdmin } from "@/app/ui/admin-top";
import { ClassesList } from "@/app/ui/admin/classes-list";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { getAdminClasses, getAdminTeachers } from "@/lib/admin-classes-data";
import { isUuid } from "@/lib/classes";
import { normalizeSchoolYear } from "@/lib/school-year";
import { classCount, meetsText, yearAfter, yearLabel } from "@/lib/school-years";
import { getPlannedClasses, getSchoolYears } from "@/lib/school-years-data";

export const metadata: Metadata = {
  title: "Admin: Classes",
};

// A school year's classes and who teaches them (docs/admin-pages-design.md
// §7). An admin can give a class to another teacher, and sees no one's work.
// ?year= another school year; ?made= how many were just made.
export default function AdminClassesPage({ searchParams }: PageProps<"/admin/classes">) {
  return (
    <AdminPageFrame
      tab="classes"
      actions={
        <Link href="/admin/classes/new" className={primaryButtonClass}>
          + New classes
        </Link>
      }
    >
      <Classes searchParams={searchParams} />
    </AdminPageFrame>
  );
}

const text = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim().slice(0, 200) : "");
const PAGE = 50;

async function Classes({ searchParams }: Pick<PageProps<"/admin/classes">, "searchParams">) {
  await requireAdmin();
  const params = await searchParams;
  const search = text(params.q);
  const teacherId = isUuid(text(params.teacher)) ? text(params.teacher) : null;
  const show = Math.min(500, Math.max(PAGE, Number.parseInt(text(params.show), 10) || PAGE));
  const made = Number.parseInt(text(params.made), 10) || 0;
  const { current, years } = await getSchoolYears();
  const known = years.some((y) => y.year === yearAfter(current)) ? years : [{ year: yearAfter(current), closedAt: null }, ...years];
  const asked = normalizeSchoolYear(text(params.year));
  const year = known.find((y) => y.year === asked)?.year ?? current;
  const [{ classes, total, teachers: filters, needTeacher }, teachers, waiting] = await Promise.all([
    getAdminClasses({ year, search, teacherId, limit: show }),
    getAdminTeachers(),
    teacherId ? [] : getPlannedClasses(year),
  ]);
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const planned = waiting
    .filter((c) => words.every((w) => c.name.toLowerCase().includes(w)))
    .map((c) => ({ id: c.id, name: c.name, periods: c.periods, meets: meetsText(c) }));
  return (
    <>
      {made > 0 && (
        <Message kind="good" role="status" className="mb-4">
          <p>
            <b>Made {classCount(made)}.</b> Each teacher sees theirs on their Home now.
          </p>
        </Message>
      )}
      <ClassesList
        key={year}
        year={year === current ? null : year}
        yearMenu={<YearMenu years={known.map((y) => [y.year, yearLabel(y, current)])} year={year} path="/admin/classes" />}
        planned={planned}
        classes={classes}
        total={total}
        filters={filters}
        needTeacher={needTeacher}
        teachers={teachers}
        search={search}
        teacherId={teacherId}
        show={show}
      />
    </>
  );
}
