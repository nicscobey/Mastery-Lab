import Link from "next/link";
import { notFound } from "next/navigation";
import { RememberStudent } from "@/app/ui/observers/remember-student";
import { StudentStrip } from "@/app/ui/observers/student-strip";
import { PageTop, backLinkClass } from "@/app/ui/page-top";
import { requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { getFamilyStudent, getLinkedStudents, type FamilyStudentView } from "@/lib/family";
import { observedPath, type ObservedPage as Page } from "@/lib/paths";

/** The student a page is about, or "not found": the same for someone not linked to them as for an id that doesn't exist. */
export async function observedStudent(studentId: string) {
  await requireUser();
  if (!isUuid(studentId)) notFound();
  const [view, students] = await Promise.all([getFamilyStudent(studentId), getLinkedStudents()]);
  if (!view) notFound();
  return { view, students };
}

/** One of the pages behind an observer's Home: the strip, the way back, its name. */
export async function ObservedSubPage({ studentId, page, title, say, children }: { studentId: string; page: Page; title: (v: FamilyStudentView) => string; say: React.ReactNode; children: (v: FamilyStudentView) => React.ReactNode }) {
  const { view, students } = await observedStudent(studentId);
  return (
    <div data-testid="observed-page">
      <RememberStudent id={studentId} />
      <StudentStrip students={students} current={studentId} page={page} />
      <PageTop>
        <Link href={observedPath(studentId)} className={backLinkClass}>
          ← {view.name}
        </Link>
        <h1 className="page-title">{title(view)}</h1>
        <p className="mt-1 text-sm text-slate-600">{say}</p>
      </PageTop>
      <div className="space-y-4">{children(view)}</div>
    </div>
  );
}
