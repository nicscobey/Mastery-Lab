import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassHeader, ClassSkeleton } from "@/app/ui/class-header";
import { UnitsBoard, type BoardFilter, type BoardSection } from "@/app/ui/units-board";
import { requireTeacher } from "@/lib/auth";
import { getClassContent, type ClassActivity, type ClassContent } from "@/lib/class-content";
import { dueSummary, periodsLabel, readiness, sharedWithLabel, unitStates, unitSummary } from "@/lib/class-units";
import { newPracticePath, newSkillPath, practicePath, skillPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "Units",
};

// A class's Units tab (docs/navigation-redesign-tech.md §3.2). ?show=practice
// or ?show=skills opens it on that filter.
export default function UnitsPage({ params, searchParams }: PageProps<"/classes/[id]/units">) {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <Units courseId={id} show={query.show === "practice" || query.show === "skills" ? query.show : "all"} />
        ))}
      </Suspense>
    </main>
  );
}

async function Units({ courseId, show }: { courseId: string; show: BoardFilter }) {
  const user = await requireTeacher();
  const content = await getClassContent(user.id, courseId);
  if (!content) notFound();
  return (
    <div className="space-y-6">
      <ClassHeader content={content} tab="units" />
      <UnitsBoard
        courseId={courseId}
        sections={boardSections(content, new Date())}
        newPracticeHref={newPracticePath(courseId)}
        newSkillHref={newSkillPath(courseId)}
        initialFilter={show}
      />
    </div>
  );
}

function boardSections(content: ClassContent, now: Date): BoardSection[] {
  const { course, units, activities, skills } = content;
  const states = unitStates(
    units.map((u) => u.id),
    course.currentUnitId,
  );
  const labelFor = new Map(content.periods.map((p) => [p.id, p.label]));

  const toActivity = (a: ClassActivity) => {
    const live = a.assignments.filter((x) => !x.archived);
    return {
      activityId: a.activityId,
      reviewId: a.reviewId,
      href: practicePath(course.id, a.reviewId),
      title: a.title,
      archived: a.archived,
      badge: a.archived ? "Archived" : a.status === "draft" ? "Draft" : null,
      skillCount: a.skillCount,
      periods: live.length ? periodsLabel(live.map((x) => labelFor.get(x.periodId) ?? "")) : null,
      due: dueSummary(
        live.map((x) => x.dueAt),
        now,
      ),
    };
  };

  const section = (id: string | null, title: string): BoardSection => {
    const state = id ? states.get(id)! : "open";
    const acts = activities.filter((a) => a.unitId === id).sort((x, y) => x.position - y.position);
    const sks = skills.filter((s) => s.unitId === id).sort((x, y) => x.position - y.position);
    return {
      id,
      title,
      state,
      summary: unitSummary({ practice: acts.length, skills: sks.length }, state),
      newPracticeHref: newPracticePath(course.id, id),
      newSkillHref: newSkillPath(course.id, id),
      activities: acts.map(toActivity),
      skills: sks.map((s) => ({
        id: s.id,
        title: s.title,
        href: skillPath(course.id, s.id),
        active: s.activeQuestions,
        needed: readiness(s.activeQuestions).needed,
        shared: sharedWithLabel(s.otherClasses.map((c) => c.name)),
        archived: s.archived,
      })),
    };
  };

  return [...units.map((u) => section(u.id, u.title)), section(null, "No unit")];
}
