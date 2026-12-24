import { UnitsList } from "@/app/ui/units-list";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassHeader, ClassSkeleton } from "@/app/ui/class-header";
import { CopiedNote } from "@/app/ui/class-start";
import { ClosedUnits } from "@/app/ui/closed-units";
import { ToastProvider } from "@/app/ui/toast";
import { UndescribedPictures } from "@/app/ui/undescribed-pictures";
import { UnitsBoard, type BoardFilter, type BoardSection } from "@/app/ui/units-board";
import { requireClassTeacher } from "@/lib/class-access";
import { getLabPickerCategories } from "@/lib/class-grade-data";
import { waitingBy } from "@/lib/needs-grading";
import { getWorkToGrade } from "@/lib/needs-grading-data";
import { getCanvasDues } from "@/lib/canvas-due";
import { copyKey, showCopied } from "@/lib/class-copy";
import { getCopyChoices } from "@/lib/class-copy-data";
import { getClassContent, type ClassActivity, type ClassContent, type ClassHandIn, type ClassLab, type ClassNote, type ClassResource, type ClassTest, type ClassVideo } from "@/lib/class-content";
import { dueSummary, periodsLabel, readiness, sharedWithLabel, unitStates, unitSummary } from "@/lib/class-units";
import { getHomeDismissals } from "@/lib/home-dismissals";
import { getLab, LABS, labSourceLine } from "@/lib/labs/registry";
import { handInPath, labActivityPath, newPracticePath, resourcePath, newSkillPath, practicePath, skillPath, testPath, videoPath } from "@/lib/paths";
import { fileKindText, fileSizeText } from "@/lib/rich-render";
import { siteName, unitFilePath } from "@/lib/unit-links";
import { unitView, type UnitView } from "@/lib/unit-weeks";
import { lengthLabel, SOURCE_LABELS } from "@/lib/videos";
import { HIDDEN, itemVisibility, SHOWN, unitVisibility } from "@/lib/visibility";

export const metadata: Metadata = {
  title: "Units",
};

// A class's Units tab (docs/navigation-redesign-tech.md §3.2). ?show=practice,
// ?show=labs, ?show=tests or ?show=skills opens it on that filter.
export default function UnitsPage({ params, searchParams }: PageProps<"/classes/[id]/units">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <Units
            courseId={id}
            show={
              query.show === "practice" || query.show === "labs" || query.show === "tests" || query.show === "videos" || query.show === "handins" || query.show === "resources" || query.show === "skills"
                ? query.show
                : "all"
            }
            view={unitView(query.view)}
          />
        ))}
      </Suspense>
    </main>
  );
}

async function Units({ courseId, show, view }: { courseId: string; show: BoardFilter; view: UnitView }) {
  const { teacherId, access } = await requireClassTeacher(courseId, "see");
  // Read alongside the class. If it isn't the teacher's class this can fail,
  // and "not found" should win, so the failure only counts when awaited.
  const categories = getLabPickerCategories(courseId);
  categories.catch(() => {});
  const content = await getClassContent(teacherId, courseId);
  if (!content) notFound();
  if (content.course.closedAt) {
    return (
      <div className="space-y-6">
        <ClassHeader content={content} tab="units" />
        <ClosedUnits course={content.course} sections={boardSections(content, new Date(), {}, new Map())} canCopy={access.canChangeSettings} />
      </div>
    );
  }
  const [gradeCategories, toGrade, dues, { classes: sources, last }, dismissed] = await Promise.all([
    categories,
    getWorkToGrade(),
    getCanvasDues(courseId),
    // Copying a class in is for whoever has all of it.
    access.canChangeSettings ? getCopyChoices(courseId) : { classes: [], last: null },
    getHomeDismissals(),
  ]);
  if (!access.canEdit) {
    return (
      <div className="space-y-6">
        <ClassHeader content={content} tab="units" />
        <UnitsList sections={boardSections(content, new Date(), waitingBy(toGrade ?? [], "activityId"), dues)} />
      </div>
    );
  }
  const justCopied = last && showCopied(last, new Date()) && !dismissed.some((d) => d.kind === "newclass" && d.key === copyKey(last.id)) ? last : null;
  return (
    <div className="space-y-6">
      <ClassHeader content={content} tab="units" />
      {justCopied && <CopiedNote courseId={courseId} copy={justCopied} inWeeks={view === "week"} />}
      <UndescribedPictures courseId={courseId} skills={content.skills} />
      <ToastProvider>
        <UnitsBoard
          courseId={courseId}
          sections={boardSections(content, new Date(), waitingBy(toGrade ?? [], "activityId"), dues)}
          newPracticeHref={newPracticePath(courseId)}
          newSkillHref={newSkillPath(courseId)}
          initialFilter={show}
          initialView={view}
          catalog={LABS}
          subject={content.course.subject}
          periods={content.periods.filter((p) => !p.archived).map((p) => ({ id: p.id, label: p.label }))}
          gradeCategories={gradeCategories}
          canCopy={sources.length > 0}
        />
      </ToastProvider>
    </div>
  );
}

function boardSections(content: ClassContent, now: Date, toGrade: Record<string, number>, dues: Map<string, string>): BoardSection[] {
  const { course, units, activities, skills } = content;
  const states = unitStates(
    units.map((u) => u.id),
    course.currentUnitId,
  );
  const livePeriods = content.periods.filter((p) => !p.archived);
  const skillFor = new Map(skills.map((k) => [k.id, k]));
  // Show / hide (U1): from the per-period rows; and the live periods it's shown to.
  const seen = (rows: { periodId: string; opensAt: string | null; archived: boolean }[]) => ({
    visibility: itemVisibility(rows, livePeriods, now, periodsLabel),
    shownTo: rows.filter((r) => !r.archived && livePeriods.some((p) => p.id === r.periodId)).map((r) => r.periodId),
  });
  // Why practice can't be shown yet: no skills, or a skill short of 10 questions.
  const practiceBlocked = (a: ClassActivity) => [
    ...(a.skillIds.length === 0 ? [{ text: "It has no skills yet.", href: practicePath(course.id, a.reviewId), fix: "Add skills" }] : []),
    ...a.skillIds
      .map((id) => skillFor.get(id))
      .filter((k) => k !== undefined && k.activeQuestions < 10)
      .map((k) => ({
        text: `${k!.title} has ${k!.activeQuestions} of the 10 questions it needs.`,
        href: skillPath(course.id, k!.id),
        fix: "Add questions",
      })),
  ];

  const toActivity = (a: ClassActivity) => {
    const live = a.assignments.filter((x) => !x.archived);
    return {
      activityId: a.activityId,
      kind: "practice" as const,
      position: a.position,
      href: practicePath(course.id, a.reviewId),
      title: a.title,
      archived: a.archived,
      badge: a.archived ? "Archived" : null,
      detail: `${a.skillCount} ${a.skillCount === 1 ? "skill" : "skills"}`,
      ...seen(a.assignments),
      immediate: false,
      blocked: practiceBlocked(a),
      canvasDue: dues.get(`practice:${a.reviewId}`) ?? null,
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
      ...seen(l.assignments),
      immediate: false,
      blocked: [],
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
      badge: t.archived ? "Archived" : null,
      detail: `${t.timeLimitMinutes} min`,
      ...seen(t.assignments),
      immediate: false,
      blocked: t.itemCount === 0 ? [{ text: "It has no questions yet.", href: testPath(course.id, t.testId), fix: "Add questions" }] : [],
      due: dueSummary(
        live.map((x) => x.closesAt),
        now,
      ),
      canvasDue: dues.get(`assessment:${t.testId}`) ?? null,
      closes: true,
      toGrade: toGrade[t.activityId] ? { count: toGrade[t.activityId], href: testPath(course.id, t.testId) } : undefined,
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
      badge: v.archived ? "Archived" : null,
      detail: [SOURCE_LABELS[v.source], lengthLabel(v.durationSeconds)].filter(Boolean).join(" · "),
      ...seen(v.assignments),
      // A video with no questions shows at once, to every period (design §1).
      immediate: v.questions === 0,
      canvasDue: dues.get(`video:${v.videoId}`) ?? null,
      blocked: v.source === "needed" ? [{ text: "It needs its video first.", href: videoPath(course.id, v.videoId), fix: "Add the video" }] : [],
      due: dueSummary(
        live.map((x) => x.dueAt),
        now,
      ),
    };
  };

  const toResource = (r: ClassResource) => ({
    activityId: r.activityId,
    kind: "resource" as const,
    position: r.position,
    href: resourcePath(course.id, r.resourceId),
    title: r.title,
    archived: false,
    badge: null,
    detail: r.linkedTo.length ? `Shown with ${r.linkedTo.length} ${r.linkedTo.length === 1 ? "item" : "items"}` : "",
    visibility: r.visible ? SHOWN : HIDDEN,
    shownTo: [],
    immediate: true,
    blocked: [],
    due: null,
    searchText: r.text,
  });

  // Headings, text (U2), links and files (U3): shown by their own flag, to the whole class, at once.
  const noteDetail = (n: ClassNote) =>
    n.kind === "link"
      ? siteName(n.url ?? "")
      : n.kind === "file"
        ? n.file
          ? `${fileKindText(n.file.mime)} · ${fileSizeText(n.file.bytes)}`
          : "The file can't be read. Remove this and add it again."
        : "";
  const toNote = (n: ClassNote) => ({
    activityId: n.activityId,
    kind: n.kind,
    position: n.position,
    href: n.kind === "link" ? (n.url ?? "") : n.kind === "file" ? unitFilePath(n.noteId) : "",
    title: n.kind === "text" ? n.text.slice(0, 80) || "Text" : n.title,
    archived: false,
    badge: null,
    detail: noteDetail(n),
    visibility: n.visible ? SHOWN : HIDDEN,
    shownTo: [],
    immediate: true,
    blocked: [],
    due: null,
    searchText: n.kind === "text" ? n.text : n.kind === "link" ? (n.url ?? undefined) : n.kind === "file" ? n.file?.name : undefined,
    note: { noteId: n.noteId, html: n.html, startsOn: n.startsOn, endsOn: n.endsOn, url: n.url },
  });

  const toHandIn = (h: ClassHandIn) => {
    const live = h.assignments.filter((x) => !x.archived);
    return {
      activityId: h.activityId,
      kind: "handin" as const,
      position: h.position,
      href: handInPath(course.id, h.handInId),
      title: h.title,
      archived: h.archived,
      badge: h.archived ? "Archived" : null,
      detail: `${h.points} ${h.points === 1 ? "point" : "points"}`,
      toGrade: toGrade[h.activityId] ? { count: toGrade[h.activityId], href: handInPath(course.id, h.handInId, "results") } : undefined,
      ...seen(h.assignments),
      immediate: false,
      blocked: [],
      canvasDue: dues.get(`hand_in:${h.handInId}`) ?? null,
      due: dueSummary(
        live.map((x) => x.dueAt),
        now,
      ),
    };
  };

  const section = (id: string | null, title: string): BoardSection => {
    const state = id ? states.get(id)! : "open";
    const u = id ? units.find((x) => x.id === id) : undefined;
    const acts = [
      ...activities.filter((a) => a.unitId === id).map(toActivity),
      ...content.labs.filter((l) => l.unitId === id).map(toLab),
      ...content.tests.filter((t) => t.unitId === id).map(toTest),
      ...content.videos.filter((v) => v.unitId === id).map(toVideo),
      ...content.handIns.filter((h) => h.unitId === id).map(toHandIn),
      ...content.resources.filter((r) => r.unitId === id).map(toResource),
      ...content.notes.filter((n) => n.unitId === id).map(toNote),
    ].sort((x, y) => x.position - y.position);
    const sks = skills.filter((s) => s.unitId === id).sort((x, y) => x.position - y.position);
    return {
      id,
      title,
      state,
      visibility: u ? unitVisibility(u, now) : "shown",
      showsAt: u?.showsAt ?? null,
      overviewHtml: u?.overviewHtml ?? "",
      summary: unitSummary(
        {
          practice: acts.filter((a) => a.kind === "practice").length,
          labs: acts.filter((a) => a.kind === "lab").length,
          tests: acts.filter((a) => a.kind === "test").length,
          videos: acts.filter((a) => a.kind === "video").length,
          handIns: acts.filter((a) => a.kind === "handin").length,
          resources: acts.filter((a) => a.kind === "resource").length,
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
