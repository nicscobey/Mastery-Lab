import Link from "next/link";
import { Suspense } from "react";
import { ShowCurrent } from "@/app/ui/observers/remember-student";
import { OverPage } from "@/app/ui/over-page";
import { getObservedGrades } from "@/lib/class-grade-data";
import { getFamilyStudent, getObservedWork, type LinkedStudent } from "@/lib/family";
import { gradeDrops, initials, missingWork, studentLine } from "@/lib/observer-home";
import { recordLooks } from "@/lib/student-record";
import { getStudentRecord, hasRecordPage } from "@/lib/student-record-data";
import { observedPath, type ObservedPage } from "@/lib/paths";

/**
 * At the top of every page about a student, and staying there: everyone this
 * observer follows, with the one on screen in navy, "Viewing now". The others
 * say what's missing. Nothing at all with one student (docs/observers-design.md).
 * From attendance or conduct, a student without that page opens on their Home.
 */
export async function StudentStrip({ students, current, page }: { students: LinkedStudent[]; current: string; /** The same page of another student; from a class, their Home. */ page?: ObservedPage }) {
  if (students.length < 2) return null;
  // Which school, only when they aren't all at the same one.
  const apart = new Set(students.flatMap((s) => s.schools)).size > 1;
  const without = new Set<string>();
  if (page === "attendance" || page === "conduct") {
    await Promise.all(students.map(async (s) => (await hasRecordPage(s.id, page)) || without.add(s.id)));
  }
  return (
    <nav aria-label="Choose a student" data-way="fresh" className="student-strip print:hidden" data-testid="student-strip">
      {/* One row however many there are, so it never takes over the screen: the rest are a swipe away. */}
      <ul className="-mx-1 flex gap-2 overflow-x-auto px-1 py-0.5">
        {students.map((s) => {
          const on = s.id === current;
          return (
            <li key={s.id} className={`shrink-0 sm:w-60 ${students.length === 2 ? "w-[calc(50%-0.25rem)] min-w-0" : "w-[43%]"}`}>
              <Link
                href={observedPath(s.id, without.has(s.id) ? undefined : page)}
                aria-current={on ? "true" : undefined}
                className={`flex h-full min-h-14 items-center gap-2.5 rounded-lg border px-2.5 py-1.5 sm:px-3 ${on ? "border-navy bg-navy text-white" : "border-box bg-white text-slate-900 hover:bg-slate-50"}`}
              >
                <span aria-hidden="true" className={`flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold max-sm:hidden ${on ? "bg-white text-navy" : "border border-box bg-white text-navy"}`}>
                  {initials(s.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block leading-tight font-bold wrap-anywhere">{s.name}</span>
                  {apart && s.schools.length > 0 && <span className="block text-[13px] leading-tight wrap-anywhere">{s.schools.join(", ")}</span>}
                  <span className="mt-0.5 block text-[13px] leading-tight">
                    {on ? (
                      "Viewing now"
                    ) : (
                      <Suspense fallback={<span className="block h-[1.25em] w-24 rounded bg-gray" />}>
                        <Line studentId={s.id} />
                      </Suspense>
                    )}
                  </span>
                </span>
                {on && (
                  <svg viewBox="0 0 16 16" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 8.5l3.2 3.2L13 4.8" />
                  </svg>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      {students.length > 2 && <ShowCurrent id={current} />}
      <OverPage />
    </nav>
  );
}

/** What's really missing, dismissed or not. */
async function Line({ studentId }: { studentId: string }) {
  const [view, work, { grades }, record] = await Promise.all([getFamilyStudent(studentId), getObservedWork(studentId), getObservedGrades(studentId), getStudentRecord(studentId)]);
  if (!view) return null;
  const { text, bad } = studentLine(missingWork(view.classes, work, grades).length, gradeDrops(view.classes, grades, new Date().getTime()).length, recordLooks(record).filter((l) => l.type === "absent").length);
  return <span className={bad ? "font-semibold text-red-800" : "text-slate-600"}>{text}</span>;
}
