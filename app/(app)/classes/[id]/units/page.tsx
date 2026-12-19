import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassHeader, ClassSkeleton } from "@/app/ui/class-header";
import { UnitsBoard, type BoardFilter, type BoardSection } from "@/app/ui/units-board";
import { requireTeacher } from "@/lib/auth";
import { getClassContent, type ClassActivity, type ClassContent, type ClassHandIn, type ClassLab, type ClassTest, type ClassVideo } from "@/lib/class-content";
import { dueSummary, periodsLabel, readiness, sharedWithLabel, unitStates, unitSummary } from "@/lib/class-units";
import { getLab, LABS, labSourceLine } from "@/lib/labs/registry";
import { handInPath, labActivityPath, newPracticePath, newSkillPath, practicePath, skillPath, testPath, videoPath } from "@/lib/paths";
import { lengthLabel, SOURCE_LABELS } from "@/lib/videos";

export const metadata: Metadata = {
  title: "Units",
};

// A class's Units tab (docs/navigation-redesign-tech.md §3.2). ?show=practice,
// ?show=labs, ?show=tests or ?show=skills opens it on that filter.
export default function UnitsPage({ params, searchParams }: PageProps<"/classes/[id]/units">) {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <Units
            courseId={id}
            show={
              query.show === "practice" || query.show === "labs" || query.show === "tests" || query.show === "videos" || query.show === "handins" || query.show === "skills"
                ? query.show
                : "all"
            }
          />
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
        catalog={LABS}
        subject={content.course.subject}
        periods={content.periods.filter((p) => !p.archived).map((p) => ({ id: p.id, label: p.label }))}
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
      kind: "practice" as const,
      position: a.position,
      href: practicePath(course.id, a.reviewId),
      title: a.title,
      archived: a.archived,
      badge: a.archived ? "Archived" : a.status === "draft" ? "Draft" : null,
      detail: `${a.skillCount} ${a.skillCount === 1 ? "skill" : "skills"}`,
      periods: live.length ? periodsLabel(live.map((x) => labelFor.get(x.periodId) ?? "")) : null,
      due: dueSummary(
        live.map((x) => x.dueAt),
        now,
      ),
    };
  };
  const toLab = (l: ClassLab) => {
    const live = l.assignments.filter((x) => !x.archived);
    const info = getLab(l.labId);
    return {
      activityId: l.activityId,
      kind: "lab" as const,
      position: l.position,
      href: labActivityPath(course.id, l.activityId),
      title: info?.name ?? l.labId,
      archived: l.archived,
      badge: l.archived ? "Archived" : null,
      detail: info ? labSourceLine(info) : "From STEMwise",
      periods: live.length ? periodsLabel(live.map((x) => labelFor.get(x.periodId) ?? "")) : null,
      due: dueSummary(
        live.map((x) => x.dueAt),
        now,
      ),
    };
  };

  const toTest = (t: ClassTest) => {
    const live = t.assignments.filter((x) => !x.archived);
    return {
      activityId: t.activityId,
      kind: "test" as const,
      testKind: t.kind,
      position: t.position,
      href: testPath(course.id, t.testId),
      title: t.title,
      archived: t.archived,
      badge: t.archived ? "Archived" : t.status === "draft" ? "Draft" : null,
      detail: `${t.timeLimitMinutes} min`,
      periods: live.length ? periodsLabel(live.map((x) => labelFor.get(x.periodId) ?? "")) : null,
      due: dueSummary(
        live.map((x) => x.closesAt),
        now,
      ),
      closes: true,
    };
  };

  const toVideo = (v: ClassVideo) => {
    const live = v.assignments.filter((x) => !x.archived);
    return {
      activityId: v.activityId,
      kind: "video" as const,
      position: v.position,
      href: videoPath(course.id, v.videoId),
      title: v.title,
      archived: v.archived,
      badge: v.archived ? "Archived" : v.assignments.length === 0 ? "Draft" : null,
      detail: [SOURCE_LABELS[v.source], lengthLabel(v.durationSeconds)].filter(Boolean).join(" · "),
      periods: live.length ? periodsLabel(live.map((x) => labelFor.get(x.periodId) ?? "")) : null,
      due: dueSummary(
        live.map((x) => x.dueAt),
        now,
      ),
    };
  };

  const toHandIn = (h: ClassHandIn) => {
    const live = h.assignments.filter((x) => !x.archived);
    return {
      activityId: h.activityId,
      kind: "handin" as const,
      position: h.position,
      href: handInPath(course.id, h.handInId),
      title: h.title,
      archived: h.archived,
      badge: h.archived ? "Archived" : h.assignments.length === 0 ? "Draft" : null,
      detail: `${h.points} ${h.points === 1 ? "point" : "points"}`,
      periods: live.length ? periodsLabel(live.map((x) => labelFor.get(x.periodId) ?? "")) : null,
      due: dueSummary(
        live.map((x) => x.dueAt),
        now,
      ),
    };
  };

  const section = (id: string | null, title: string): BoardSection => {
    const state = id ? states.get(id)! : "open";
    const acts = [
      ...activities.filter((a) => a.unitId === id).map(toActivity),
      ...content.labs.filter((l) => l.unitId === id).map(toLab),
      ...content.tests.filter((t) => t.unitId === id).map(toTest),
      ...content.videos.filter((v) => v.unitId === id).map(toVideo),
      ...content.handIns.filter((h) => h.unitId === id).map(toHandIn),
    ].sort((x, y) => x.position - y.position);
    const sks = skills.filter((s) => s.unitId === id).sort((x, y) => x.position - y.position);
    return {
      id,
      title,
      state,
      summary: unitSummary(
        {
          practice: acts.filter((a) => a.kind === "practice").length,
          labs: acts.filter((a) => a.kind === "lab").length,
          tests: acts.filter((a) => a.kind === "test").length,
          videos: acts.filter((a) => a.kind === "video").length,
          handIns: acts.filter((a) => a.kind === "handin").length,
          skills: sks.length,
        },
        state,
      ),
      newPracticeHref: newPracticePath(course.id, id),
      newSkillHref: newSkillPath(course.id, id),
      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- position only orders the list
      activities: acts.map(({ position, ...a }) => a),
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
