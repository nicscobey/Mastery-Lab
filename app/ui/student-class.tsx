import Link from "next/link";
import { extraCreditText } from "@/lib/star-extra-credit";
import type { MyExtraCredit } from "@/lib/star-extra-credit-data";
import { Card } from "@/app/ui/card";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { StatusBadge } from "@/app/ui/student-class-list";
import { AssignmentRow, SkillChip, studentSkillsPath } from "@/app/ui/student-work";
import { openUnitId, skillsWord } from "@/lib/student-pages";
import type { StudentAssignment, StudentCourse, StudentSkill } from "@/lib/student-pages-data";

// A student's class page and its tabs ("Student — Class page" and "Student —
// My skills", docs/redesign-phase-6-plan.md §2, §3).

export function StudentClassHeader({ course, tab }: { course: StudentCourse; tab: "work" | "skills" }) {
  const current = course.units.find((u) => u.id === course.currentUnitId);
  const tabs = [
    { id: "work", label: "Unit work", href: `/classes/${course.id}` },
    { id: "skills", label: "My skills", href: studentSkillsPath(course.id) },
  ] as const;
  return (
    <header className="space-y-4">
      <Link href="/classes" className="text-sm font-medium text-slate-600 hover:text-slate-900">
        &larr; Classes
      </Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{course.name}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {[course.periodLabel, current && `Now: ${current.title}`].filter(Boolean).join(" · ")}
        </p>
      </div>
      <nav aria-label="Class" className="flex gap-7 border-b border-slate-200">
        {tabs.map((t) => (
          <Link
            key={t.id}
            href={t.href}
            aria-current={t.id === tab ? "page" : undefined}
            className={`-mb-px border-b-2 px-0.5 py-2.5 text-sm font-medium ${
              t.id === tab
                ? "border-brand-600 font-semibold text-brand-800"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

/** A class the student was removed from (or whose period was archived): no content, as before. */
export function StudentClassGone({ name, archived = false }: { name: string; archived?: boolean }) {
  return (
    <>
      <Link href="/classes" className="text-sm font-medium text-slate-600 hover:text-slate-900">
        &larr; Classes
      </Link>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{name}</h1>
        <StatusBadge tone="slate">{archived ? "Archived" : "Removed"}</StatusBadge>
      </div>
      <Card className="mt-8">
        <p className="px-5 py-6 text-sm text-slate-500">
          {archived
            ? "This class has been archived, so its assignments aren't available."
            : "You're no longer in this class, so its assignments aren't available."}
        </p>
      </Card>
    </>
  );
}

type UnitGroup = {
  id: string;
  title: string;
  assignments: StudentAssignment[];
  skills: StudentSkill[];
};

/** Units with work for the student: current first, then newest first; "Other assignments" last. */
function unitGroups(course: StudentCourse): UnitGroup[] {
  const byUnit = (unitId: string | null) =>
    course.assignments
      .filter((a) => a.unitId === unitId)
      .sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
  const groups: UnitGroup[] = course.units.map((u) => ({
    id: u.id,
    title: u.title,
    assignments: byUnit(u.id),
    skills: course.skills.filter((s) => s.unitId === u.id),
  }));
  const known = new Set(course.units.map((u) => u.id));
  const other = course.assignments
    .filter((a) => a.unitId === null || !known.has(a.unitId))
    .sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
  groups.push({
    id: "other",
    title: "Other assignments",
    assignments: other,
    skills: course.skills.filter((s) => s.unitId === null || !known.has(s.unitId)),
  });
  return groups.filter((g) => g.assignments.length > 0);
}

export function UnitWork({ course, extraCredit = [] }: { course: StudentCourse; extraCredit?: MyExtraCredit[] }) {
  const groups = unitGroups(course);
  const openId = openUnitId(
    groups.map((g) => ({ id: g.id, open: g.assignments.filter((a) => a.state === "open") })),
    course.currentUnitId,
  ) ?? groups[0]?.id;

  return (
    <div className="mt-8 space-y-4">
      {groups.length === 0 && (
        <Card>
          <p className="px-5 py-6 text-sm text-slate-500">
            No assignments in this class yet. They&rsquo;ll appear here when your teacher assigns work.
          </p>
        </Card>
      )}
      {groups.map((g) => {
        const proficient = g.skills.filter((s) => s.state === "proficient").length;
        const done = g.assignments.filter((a) => a.state === "done").length;
        const isCurrent = g.id === course.currentUnitId;
        return (
          <details
            key={g.id}
            open={g.id === openId}
            className="group overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
            data-testid="student-unit"
          >
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-5 py-4 hover:bg-slate-50">
              <span className="flex items-center gap-2">
                <span className="font-semibold text-slate-900">{g.title}</span>
                {isCurrent && <StatusBadge tone="accent">Current</StatusBadge>}
              </span>
              <span className="text-sm text-slate-500">
                {g.skills.length > 0 && `Proficient in ${proficient} of ${g.skills.length} ${skillsWord(g.skills.length)} · `}
                {done} of {g.assignments.length} done
              </span>
            </summary>
            <div className="border-t border-slate-100">
              {g.skills.length > 0 && (
                <div className="px-5 py-4">
                  <p className="text-sm text-slate-700">
                    You&rsquo;re proficient in{" "}
                    <strong>
                      {proficient} of {g.skills.length} {skillsWord(g.skills.length)}
                    </strong>{" "}
                    ·{" "}
                    <Link href={studentSkillsPath(course.id)} className="font-medium text-brand-700 hover:text-brand-800">
                      What to practice next
                    </Link>
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {g.skills.map((s) => (
                      <SkillChip key={s.id} skill={s} />
                    ))}
                  </div>
                </div>
              )}
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {g.assignments.map((a) => (
                  <AssignmentRow key={a.id} a={a} showClass={false} />
                ))}
              </ul>
              {/* Extra credit for stars (GS3), only what the teacher lets students see. */}
              {extraCredit
                .filter((x) => (x.unitId ? x.unitId === g.id : g.assignments.some((a) => a.kind === "practice" && a.reviewId === x.reviewId)))
                .map((x) => (
                  <p key={x.id} className="border-t border-slate-100 px-5 py-3 text-sm text-slate-700" data-testid="student-extra-credit">
                    <span className="font-semibold text-amber-900">Extra credit:</span> {x.title} stars ·{" "}
                    <strong className="tabular-nums">{extraCreditText(x.points, x.possible)}</strong> points
                    {x.starTarget !== null && (
                      <span className="text-slate-500">
                        {" "}
                        · {x.stars} of {x.starTarget} stars
                      </span>
                    )}
                  </p>
                ))}
            </div>
          </details>
        );
      })}

      <Card className="p-5">
        <h2 className="text-base font-semibold text-slate-900">Practice on your own</h2>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-600">Try a lab in free play. It doesn&rsquo;t count for a grade.</p>
          <Link href="/labs" className={secondaryButtonClass}>
            Labs
          </Link>
        </div>
      </Card>
    </div>
  );
}
