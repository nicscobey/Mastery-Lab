// "See as a student" (docs/units-page-design.md §2 toolbar, U1): the class
// page as one period's students see it, built from the teacher's own view of
// the class, with nobody's work in it (everything Not started). The same
// rules as the students' own page: a unit that's hidden or not yet at its date
// shows nothing; an item (practice, lab, video, hand-in) shows once its period row is open (an assessment a
// week before); a resource, heading, text, link or file once shown. No student account is used.
import type { ClassContent } from "@/lib/class-content";
import { getLab } from "@/lib/labs/registry";
import type { StudentAssignment, StudentCourse } from "@/lib/student-pages-data";
import { unitVisibility } from "@/lib/visibility";

const WEEK = 7 * 24 * 3600 * 1000;

export function previewCourse(content: ClassContent, periodId: string, now: Date): StudentCourse {
  const period = content.periods.find((p) => p.id === periodId);
  const shownUnits = content.units.filter((u) => unitVisibility(u, now) === "shown");
  const inShownUnit = (unitId: string | null) => unitId === null || shownUnits.some((u) => u.id === unitId);
  const open = (opensAt: string | null, ahead = 0) => !opensAt || Date.parse(opensAt) <= now.getTime() + ahead;
  const past = (iso: string | null) => iso !== null && Date.parse(iso) < now.getTime();

  const base = {
    reviewId: "",
    periodId,
    courseId: content.course.id,
    className: content.course.name,
    skillsTotal: 0,
    skillsProficient: 0,
    currentPct: 0,
    finalized: false,
    gradePct: null,
    inProgressAttemptId: null,
    answered: false,
    lab: null,
  } satisfies Partial<StudentAssignment>;

  const assignments: StudentAssignment[] = [];
  for (const a of content.activities) {
    if (a.archived || !inShownUnit(a.unitId)) continue;
    const row = a.assignments.find((x) => x.periodId === periodId && !x.archived && open(x.opensAt));
    if (!row) continue;
    assignments.push({
      ...base,
      id: row.id,
      kind: "practice",
      reviewId: a.reviewId,
      title: a.title,
      mode: row.dueAt ? "graded" : "formative",
      dueAt: row.dueAt,
      skillsTotal: a.skillCount,
      state: row.dueAt && past(row.dueAt) ? "past_due" : "open",
      unitId: a.unitId,
      position: a.position,
      activityId: a.activityId,
    });
  }
  for (const l of content.labs) {
    if (l.archived || !inShownUnit(l.unitId)) continue;
    const row = l.assignments.find((x) => x.periodId === periodId && !x.archived && open(x.opensAt));
    if (!row) continue;
    assignments.push({
      ...base,
      id: row.id,
      kind: "lab",
      title: getLab(l.labId)?.name ?? l.labId,
      mode: row.graded ? "graded" : "formative",
      dueAt: row.dueAt,
      lab: {
        labId: l.labId,
        status: row.dueAt && past(row.dueAt) ? "missing" : "not_started",
        bestPct: null,
        inProgressLabel: null,
        inProgressAttemptId: null,
        lastActivityAt: null,
        completion: row.completion,
      },
      state: row.dueAt && past(row.dueAt) ? "past_due" : "open",
      unitId: l.unitId,
      position: l.position,
      activityId: l.activityId,
    });
  }
  for (const t of content.tests) {
    if (t.archived || !inShownUnit(t.unitId)) continue;
    const row = t.assignments.find((x) => x.periodId === periodId && !x.archived && open(x.opensAt, WEEK));
    if (!row) continue;
    const status = !open(row.opensAt) ? "upcoming" : past(row.closesAt) ? "closed" : "open";
    assignments.push({
      ...base,
      id: row.id,
      kind: "test",
      title: t.title,
      mode: row.graded ? "graded" : "formative",
      dueAt: row.closesAt,
      test: {
        kind: t.kind,
        status,
        minutes: t.timeLimitMinutes,
        opensAt: row.opensAt,
        released: false,
        scorePercent: null,
        pointsEarned: null,
        pointsPossible: null,
        anotherAttempt: false,
        attemptsUsed: 0,
        lateDeduction: 0,
      },
      state: status === "closed" ? "past_due" : "open",
      unitId: t.unitId,
      position: t.position,
      activityId: t.activityId,
    });
  }
  for (const v of content.videos) {
    if (v.archived || !inShownUnit(v.unitId)) continue;
    const row = v.assignments.find((x) => x.periodId === periodId && !x.archived && open(x.opensAt));
    if (!row) continue;
    assignments.push({
      ...base,
      id: row.id,
      kind: "video",
      title: v.title,
      mode: v.gradedQuestions > 0 ? "graded" : "formative",
      dueAt: row.dueAt,
      video: {
        status: "not_started",
        lengthSeconds: v.durationSeconds,
        positionSeconds: null,
        startSeconds: 0,
        questionsTotal: v.questions,
        questionsDone: 0,
        finished: false,
        pointsEarned: 0,
        pointsPossible: 0,
        excused: false,
      },
      state: row.dueAt && past(row.dueAt) ? "past_due" : "open",
      unitId: v.unitId,
      position: v.position,
      activityId: v.activityId,
    });
  }

  for (const h of content.handIns) {
    if (h.archived || !inShownUnit(h.unitId)) continue;
    const row = h.assignments.find((x) => x.periodId === periodId && !x.archived && open(x.opensAt));
    if (!row) continue;
    assignments.push({
      ...base,
      id: row.id,
      kind: "handin",
      title: h.title,
      mode: "graded",
      dueAt: row.dueAt,
      handIn: { status: "not_started", draftPages: 0, pageCount: null, late: false, closeAt: row.closesAt },
      state: row.dueAt && past(row.dueAt) ? "past_due" : "open",
      unitId: h.unitId,
      position: h.position,
      activityId: h.activityId,
    });
  }

  const resources = content.resources.filter((r) => r.visible && inShownUnit(r.unitId));
  return {
    id: content.course.id,
    name: content.course.name,
    color: "slate",
    periodLabel: period?.label ?? null,
    currentUnitId: content.course.currentUnitId,
    units: shownUnits.map((u) => ({ id: u.id, title: u.title, position: u.position, overviewHtml: u.overviewHtml ?? "" })),
    assignments,
    skills: [],
    resources: resources.map((r) => ({ id: r.resourceId, title: r.title, unitId: r.unitId, position: r.position })),
    pinned: resources
      .filter((r) => r.pinnedAt !== null)
      .sort((x, y) => Date.parse(x.pinnedAt!) - Date.parse(y.pinnedAt!))
      .map((r) => ({ id: r.resourceId, title: r.title })),
    notes: (content.notes ?? [])
      .filter((n) => n.visible && inShownUnit(n.unitId))
      .map((n) => ({
        id: n.noteId,
        kind: n.kind,
        title: n.title,
        html: n.html,
        startsOn: n.startsOn,
        endsOn: n.endsOn,
        url: n.url,
        file: n.file ? { mime: n.file.mime, bytes: n.file.bytes } : null,
        unitId: n.unitId,
        position: n.position,
      })),
  };
}
