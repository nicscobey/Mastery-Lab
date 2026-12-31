import "server-only";
import type { BoardSection } from "@/app/ui/units-board";
import type { ClassActivity, ClassContent, ClassHandIn, ClassLab, ClassNote, ClassResource, ClassTest, ClassVideo } from "@/lib/class-content";
import { dueSummary, periodsLabel, readiness, sharedWithLabel, unitStates, unitSummary } from "@/lib/class-units";
import { usesBoneList } from "@/lib/labs/dissection/labs";
import { getLab, labSourceLine } from "@/lib/labs/registry";
import { checkInPath, handInPath, labActivityPath, newPracticePath, newSkillPath, notesPath, practicePath, resourcePath, skillPath, testPath, videoPath } from "@/lib/paths";
import { forStudents, givenWords, hasAnswers, hasHandout, madeHere, partList, presentHref, studentsStuck, videoStuck, whoIsSet } from "@/lib/notes";
import { fileKindText, fileSizeText } from "@/lib/rich-render";
import { questionsLabel } from "@/lib/test-rules";
import { siteName, unitFilePath } from "@/lib/unit-links";
import { submitByOf, type SubmitBy } from "@/lib/submit-by";
import { lengthLabel, SOURCE_LABELS } from "@/lib/videos";
import { HIDDEN, itemVisibility, SHOWN, unitVisibility } from "@/lib/visibility";
import { lessonMark } from "@/lib/lessons/kind";

/** A class's things as Units and Materials show them: each unit in order, then what's in no unit. */
export function boardSections(
  content: ClassContent,
  now: Date,
  toGrade: Record<string, number>,
  dues: Map<string, string>,
  /** What isn't simply online (getSubmitWays), and papers still to check in, by class item. */
  { ways, toCheckIn = {} }: { ways: ReadonlyMap<string, SubmitBy>; toCheckIn?: Record<string, number> },
): BoardSection[] {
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
      refId: a.reviewId,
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
      refId: l.activityId,
      kind: "lab" as const,
      ...lessonMark(l.labId),
      ...(usesBoneList(l.labId) && { boneList: true as const }),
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
      refId: t.testId,
      kind: "test" as const,
      testKind: t.kind,
      position: t.position,
      href: testPath(course.id, t.testId),
      title: t.title,
      archived: t.archived,
      badge: t.archived ? "Archived" : null,
      detail: [`${t.timeLimitMinutes} min`, t.toCheck > 0 && !t.archived && `${questionsLabel(t.toCheck)} to check`].filter(Boolean).join(" · "),
      ...seen(t.assignments),
      immediate: false,
      blocked: t.itemCount === 0 ? [{ text: "It has no questions yet.", href: testPath(course.id, t.testId), fix: "Add questions" }] : t.toCheck > 0 ? [{ text: "Read the questions we picked first.", href: testPath(course.id, t.testId), fix: "Read them" }] : [],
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
      refId: v.videoId,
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
    refId: r.resourceId,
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

  // Headings, text (U2), links, files (U3) and notes: shown by their own flag, to the whole class, at once.
  const noteDetail = (n: ClassNote) =>
    n.kind === "link"
      ? siteName(n.url ?? "")
      : n.kind === "file"
        ? n.file
          ? `${fileKindText(n.file.mime)} · ${fileSizeText(n.file.bytes)}`
          : "The file can't be read. Remove this and add it again."
        : n.kind === "notes"
          ? [(n.visible && givenWords(whoIsSet(n, livePeriods).answers, livePeriods)) || partList(n.parts, n.videos.length), (n.parts.some(studentsStuck) || n.videos.some(videoStuck)) && "Students can’t open something in it yet"].filter(Boolean).join(" · ")
          : "";
  /** Notes can be shown to some periods only; the rest are for the whole class. */
  const seenBy = (n: ClassNote) => {
    if (!n.visible) return HIDDEN;
    return n.waits.length === 0 ? SHOWN : itemVisibility(whoIsSet(n, livePeriods).handout.map((periodId) => ({ periodId, opensAt: null, archived: false })), livePeriods, now, periodsLabel);
  };
  const toNote = (n: ClassNote) => ({
    activityId: n.activityId,
    refId: n.noteId,
    kind: n.kind,
    position: n.position,
    href: n.kind === "link" ? (n.url ?? "") : n.kind === "file" ? unitFilePath(n.noteId) : n.kind === "notes" ? notesPath(course.id, n.noteId) : "",
    title: n.kind === "text" ? n.text.slice(0, 80) || "Text" : n.title,
    archived: false,
    badge: null,
    detail: noteDetail(n),
    visibility: seenBy(n),
    shownTo: [],
    immediate: true,
    // Slides are only for the teacher: with nothing else, students would open an empty page.
    blocked: n.kind === "notes" && !forStudents(n.parts, n.videos) ? [{ text: "There’s nothing for students in it yet.", href: notesPath(course.id, n.noteId), fix: "Add a handout" }] : [],
    ...(n.kind === "notes" && { notes: { present: presentHref(n.noteId, n.parts), made: madeHere(n.parts), handout: hasHandout(n.parts, n.videos), answers: hasAnswers(n.parts, n.videos), set: whoIsSet(n, livePeriods) } }),
    due: null,
    searchText: n.kind === "text" ? n.text : n.kind === "link" ? (n.url ?? undefined) : n.kind === "file" ? n.file?.name : undefined,
    note: { noteId: n.noteId, html: n.html, startsOn: n.startsOn, endsOn: n.endsOn, url: n.url },
  });

  const toHandIn = (h: ClassHandIn) => {
    const live = h.assignments.filter((x) => !x.archived);
    return {
      activityId: h.activityId,
      refId: h.handInId,
      kind: "handin" as const,
      position: h.position,
      href: handInPath(course.id, h.handInId),
      title: h.title,
      archived: h.archived,
      badge: h.archived ? "Archived" : null,
      detail: `${h.points} ${h.points === 1 ? "point" : "points"}`,
      toGrade: toGrade[h.activityId] ? { count: toGrade[h.activityId], href: handInPath(course.id, h.handInId, "results") } : undefined,
      toCheckIn: toCheckIn[h.activityId] ? { count: toCheckIn[h.activityId], href: checkInPath(course.id, h.handInId) } : undefined,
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
          labs: acts.filter((a) => a.kind === "lab" && !("lesson" in a)).length,
          lessons: acts.filter((a) => "lesson" in a).length,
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
      activities: acts.map(({ position, ...a }) => ({ ...a, submitBy: submitByOf(a.kind, ways.get(a.activityId)) })),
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
