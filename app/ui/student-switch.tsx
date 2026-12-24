import Link from "next/link";
import { DetailsCaret } from "@/app/ui/caret";
import type { LinkedStudent } from "@/lib/family";
import { familyStudentPath } from "@/lib/paths";

/** For an observer of more than one student: a button that opens the list of them (docs/grades-page-design.md). */
export function StudentSwitch({ students, current, label }: { students: LinkedStudent[]; current: string; label?: string }) {
  const name = students.find((s) => s.id === current)?.name ?? "";
  return (
    <details className="group relative inline-block print:hidden" data-testid="student-switch" key={current}>
      <summary className="btn btn-small btn-plain cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <span className="sr-only">Student: {name}. Change student</span>
        <span aria-hidden="true">{label ?? name}</span>
        <DetailsCaret />
      </summary>
      <div className="menu menu-sheet paper absolute top-full left-0 z-40 mt-1 max-h-[70dvh] w-64 overflow-y-auto">
        {students.map((s) => (
          <Link key={s.id} href={familyStudentPath(s.id)} aria-current={s.id === current ? "page" : undefined} className={`menu-item ${s.id === current ? "font-bold" : ""}`}>
            {s.name}
          </Link>
        ))}
        <div className="border-t border-itemline">
          <Link href="/family" className="menu-item">
            All students
          </Link>
        </div>
      </div>
    </details>
  );
}
