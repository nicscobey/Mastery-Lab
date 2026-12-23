import Link from "next/link";
import { PagePicker, PageTabs } from "@/app/ui/page-tabs";
import { PageTop, backLinkClass } from "@/app/ui/page-top";
import { firstNameOf, type FamilyClassOverview } from "@/lib/class-overview";
import { familyClassPath, familyStudentPath, familySyllabusPath } from "@/lib/paths";

/** The top of a parent's page for one of their student's classes. */
export function FamilyClassHeader({ studentId, courseId, overview, tab }: { studentId: string; courseId: string; overview: FamilyClassOverview; tab: "overview" | "syllabus" }) {
  const tabs = [
    { id: "overview", label: "Overview", href: familyClassPath(studentId, courseId) },
    ...(overview.hasSyllabus || tab === "syllabus" ? [{ id: "syllabus", label: "Syllabus", href: familySyllabusPath(studentId, courseId) }] : []),
  ];
  return (
    <PageTop tabs>
      <Link href={familyStudentPath(studentId)} className={`${backLinkClass} sideways:hidden`}>
        ← {overview.student}
      </Link>
      <div className="flex items-center justify-between gap-4 sideways:min-h-11 sideways:pb-1">
        <h1 className="page-title sideways:truncate">{overview.name}</h1>
        <PagePicker tabs={tabs} current={tab} label="Class" />
      </div>
      <p className="mt-1 text-sm text-slate-600 sideways:hidden">
        {[overview.period, `What ${firstNameOf(overview.student)} sees in this class. You can look, not change anything.`].filter(Boolean).join(" · ")}
      </p>
      <PageTabs tabs={tabs} current={tab} label="Class" shared />
    </PageTop>
  );
}
