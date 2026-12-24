import type { Metadata } from "next";
import { CLASS_PAGE, ClassesList } from "@/app/ui/admin/classes-list";
import { AdminPageFrame, requireAdmin } from "@/app/ui/admin-top";
import { getAdminClasses, getAdminTeachers } from "@/lib/admin-classes-data";
import { isUuid } from "@/lib/classes";

export const metadata: Metadata = {
  title: "Admin: Classes",
};

// Every class this school year and who teaches it (docs/admin-pages-design.md
// §7). An admin can give a class to another teacher, and sees no one's work.
export default function AdminClassesPage({ searchParams }: PageProps<"/admin/classes">) {
  return (
    <AdminPageFrame tab="classes">
      <Classes searchParams={searchParams} />
    </AdminPageFrame>
  );
}

const text = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim().slice(0, 200) : "");

async function Classes({ searchParams }: Pick<PageProps<"/admin/classes">, "searchParams">) {
  await requireAdmin();
  const params = await searchParams;
  const search = text(params.q);
  const teacherId = isUuid(text(params.teacher)) ? text(params.teacher) : null;
  const show = Math.min(500, Math.max(CLASS_PAGE, Number.parseInt(text(params.show), 10) || CLASS_PAGE));
  const [{ classes, total, teachers: filters, needTeacher }, teachers] = await Promise.all([
    getAdminClasses({ search, teacherId, limit: show }),
    getAdminTeachers(),
  ]);
  return <ClassesList classes={classes} total={total} filters={filters} needTeacher={needTeacher} teachers={teachers} search={search} teacherId={teacherId} show={show} />;
}
