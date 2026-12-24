import Link from "next/link";
import { gradeText } from "@/lib/class-grade";
import type { FamilyClass } from "@/lib/family";
import { familyClassPath, familyGradesPath } from "@/lib/paths";
import type { StudentClassGrade } from "@/lib/student-class-grade";
import { groupOf, weekChange, weekChangeText } from "@/lib/what-if";

/** An observed student's classes, each with the grade the student sees and what's missing. */
export function ObservedClasses({ studentId, classes, grades, now }: { studentId: string; classes: FamilyClass[]; grades: Map<string, StudentClassGrade>; now: number }) {
  if (classes.length === 0) return <p className="px-4 py-4 text-sm text-slate-600">Not in any classes right now.</p>;
  return (
    <ul className="divide-y divide-slate-200" data-testid="family-classes">
      {classes.map((c) => {
        const g = grades.get(c.courseId);
        const overall = g?.currentYear ? g.grade.overall : null;
        // The same count as on the page this opens: Grades, or Overview until there's a grade.
        const missing = g && overall !== null ? g.items.filter((i) => groupOf(i) === "missing").length : c.missing;
        const change = g && overall !== null ? weekChange(g, now) : null;
        return (
          <li key={`${c.courseId}:${c.period}`}>
            {/* With a grade, straight to what it's made of; Overview is the tab beside it. */}
            <Link
              href={overall === null ? familyClassPath(studentId, c.courseId) : familyGradesPath(studentId, c.courseId)}
              className="flex min-h-16 items-center justify-between gap-3 px-4 py-2.5 hover:bg-slate-50"
            >
              <span className="min-w-0">
                <span className="block font-semibold text-navy underline underline-offset-2">{c.course}</span>
                <span className="mt-0.5 block text-sm text-slate-600">{[c.teacher, c.period].filter(Boolean).join(" · ")}</span>
                {missing > 0 && <span className="mt-0.5 block text-sm font-semibold text-red-800">{missing} missing</span>}
              </span>
              <span className="shrink-0 text-right">
                {overall === null ? (
                  <span className="block text-sm text-slate-600">No grade yet</span>
                ) : (
                  <span className="block text-xl font-semibold tabular-nums text-slate-900" data-testid="observed-grade">
                    {gradeText(overall)}
                    {g!.grade.letter && ` ${g!.grade.letter}`}
                  </span>
                )}
                {change && <span className="block text-sm text-slate-600">{weekChangeText(change, false)}</span>}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
