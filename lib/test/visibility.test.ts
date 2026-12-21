// Show / hide on the Units list (lib/visibility.ts) and "See as a student"
// (lib/student-preview.ts), U1.
import test from "node:test";
import assert from "node:assert/strict";
import type { ClassContent } from "@/lib/class-content";
import { periodsLabel } from "@/lib/class-units";
import { previewCourse } from "@/lib/student-preview";
import { eyeLabel, itemVisibility, showButtonLabel, unitVisibility } from "@/lib/visibility";

const now = new Date("2027-01-10T12:00:00Z");
const P = [
  { id: "p1", label: "Period 1" },
  { id: "p2", label: "Period 2" },
  { id: "p3", label: "Period 3" },
];
const past = "2027-01-09T12:00:00Z";
const later = "2027-01-12T15:00:00Z";
const row = (periodId: string, opensAt = past, archived = false) => ({ periodId, opensAt, archived });

test("no live row is hidden; archived rows and archived periods don't count", () => {
  assert.deepEqual(itemVisibility([], P, now, periodsLabel), { hidden: true, only: null, showsAt: null });
  assert.equal(itemVisibility([row("p1", past, true)], P, now, periodsLabel).hidden, true);
  assert.equal(itemVisibility([row("gone")], P, now, periodsLabel).hidden, true);
});

test("every period, now: shown with no words; some periods: Only …; all later: shows on the soonest", () => {
  assert.deepEqual(itemVisibility(P.map((p) => row(p.id)), P, now, periodsLabel), { hidden: false, only: null, showsAt: null });
  const some = itemVisibility([row("p3"), row("p2")], P, now, periodsLabel);
  assert.equal(some.only, periodsLabel(["Period 2", "Period 3"]));
  const dated = itemVisibility([row("p1", later), row("p2", "2027-01-11T08:00:00Z"), row("p3", later)], P, now, periodsLabel);
  assert.equal(dated.showsAt, "2027-01-11T08:00:00.000Z");
  assert.equal(dated.only, null);
  // One period open now: not "shows on".
  assert.equal(itemVisibility([row("p1"), row("p2", later), row("p3", later)], P, now, periodsLabel).showsAt, null);
});

test("the eye says the state in words, then what a click does", () => {
  const when = () => "Mon, Jan 12, 7:00 AM";
  assert.equal(eyeLabel({ hidden: true, only: null, showsAt: null }, when), "Hidden from students. Click to show.");
  assert.equal(eyeLabel({ hidden: false, only: null, showsAt: null }, when), "Shown to students. Click to hide.");
  assert.equal(eyeLabel({ hidden: false, only: "P2 · P3", showsAt: null }, when), "Shown to only P2 · P3. Click to hide.");
  assert.equal(eyeLabel({ hidden: false, only: null, showsAt: later }, when), "Shows Mon, Jan 12, 7:00 AM. Click to hide.");
  assert.equal(showButtonLabel(1), "Show to 1 period");
  assert.equal(showButtonLabel(3), "Show to 3 periods");
});

test("a unit: hidden, shows on a date (until it comes), shown", () => {
  assert.equal(unitVisibility({ hidden: true, showsAt: null }, now), "hidden");
  assert.equal(unitVisibility({ hidden: false, showsAt: later }, now), "scheduled");
  assert.equal(unitVisibility({ hidden: false, showsAt: past }, now), "shown");
  assert.equal(unitVisibility({}, now), "shown");
});

// A class: Unit 1 shown, Unit 2 hidden, Unit 3 shows later.
function content(): ClassContent {
  const practice = (activityId: string, unitId: string | null, rows: ClassContent["activities"][number]["assignments"]) => ({
    activityId,
    reviewId: `r-${activityId}`,
    title: `Practice ${activityId}`,
    status: "published" as const,
    archived: false,
    unitId,
    position: 1,
    skillCount: 2,
    skillIds: [],
    assignments: rows,
  });
  const live = (periodId: string, opensAt = past) => ({ id: `a-${periodId}-${opensAt}`, periodId, opensAt, dueAt: null, archived: false });
  return {
    course: { id: "c", name: "Chem", subject: "chemistry", schoolYear: "2026-27", archived: false, currentUnitId: null },
    periods: [
      { id: "p1", label: "Period 1", archived: false, activeStudents: 3 },
      { id: "p2", label: "Period 2", archived: false, activeStudents: 3 },
    ],
    units: [
      { id: "u1", title: "Unit 1", position: 1, hidden: false, showsAt: null },
      { id: "u2", title: "Unit 2", position: 2, hidden: true, showsAt: null },
      { id: "u3", title: "Unit 3", position: 3, hidden: false, showsAt: later },
    ],
    activities: [
      practice("shown", "u1", [live("p1")]),
      practice("other-period", "u1", [live("p2")]),
      practice("archived-row", "u1", [{ ...live("p1"), archived: true }]),
      practice("opens-later", "u1", [live("p1", later)]),
      practice("in-hidden-unit", "u2", [live("p1")]),
      practice("in-later-unit", "u3", [live("p1")]),
      practice("no-unit", null, [live("p1")]),
    ],
    labs: [],
    handIns: [],
    tests: [
      {
        activityId: "t",
        testId: "t",
        title: "Quiz next week",
        kind: "quiz",
        status: "published",
        archived: false,
        unitId: "u1",
        position: 2,
        timeLimitMinutes: 20,
        itemCount: 3,
        assignments: [{ id: "ta", periodId: "p1", opensAt: later, closesAt: null, archived: false, graded: true }],
      },
    ],
    videos: [],
    resources: [
      { activityId: "r1", resourceId: "r1", title: "Notes", visible: true, unitId: "u1", position: 3, text: "", linkedTo: [], pinnedAt: null },
      { activityId: "r2", resourceId: "r2", title: "Draft notes", visible: false, unitId: "u1", position: 4, text: "", linkedTo: [], pinnedAt: null },
      { activityId: "r3", resourceId: "r3", title: "Hidden unit notes", visible: true, unitId: "u2", position: 1, text: "", linkedTo: [], pinnedAt: "2027-01-01T00:00:00Z" },
    ],
    notes: [
      { activityId: "n1", noteId: "n1", kind: "heading", title: "Week 1", html: "", text: "", startsOn: "2027-01-04", endsOn: null, url: null, file: null, visible: true, unitId: "u1", position: 5 },
      { activityId: "n2", noteId: "n2", kind: "text", title: "", html: "<p>Draft note</p>", text: "Draft note", startsOn: null, endsOn: null, url: null, file: null, visible: false, unitId: "u1", position: 6 },
      { activityId: "n3", noteId: "n3", kind: "text", title: "", html: "<p>Hidden unit</p>", text: "Hidden unit", startsOn: null, endsOn: null, url: null, file: null, visible: true, unitId: "u2", position: 2 },
      // Links and files (U3).
      { activityId: "n4", noteId: "n4", kind: "link", title: "Gas sim", html: "", text: "", url: "https://phet.colorado.edu/x", file: null, startsOn: null, endsOn: null, visible: true, unitId: "u1", position: 7 },
      { activityId: "n5", noteId: "n5", kind: "file", title: "Draft sheet", html: "", text: "", url: null, file: { id: "f1", name: "Sheet.pdf", mime: "application/pdf", bytes: 2048 }, startsOn: null, endsOn: null, visible: false, unitId: "u1", position: 8 },
      { activityId: "n6", noteId: "n6", kind: "file", title: "Hidden unit sheet", html: "", text: "", url: null, file: { id: "f2", name: "S.pdf", mime: "application/pdf", bytes: 10 }, startsOn: null, endsOn: null, visible: true, unitId: "u2", position: 3 },
    ],
    skills: [],
    otherClasses: [],
  };
}

test("See as a student: only the period's open work, in shown units; assessments a week ahead; shown resources", () => {
  const course = previewCourse(content(), "p1", now);
  assert.equal(course.periodLabel, "Period 1");
  assert.deepEqual(course.units.map((u) => u.id), ["u1"]);
  assert.deepEqual(course.assignments.map((a) => a.title).sort(), ["Practice no-unit", "Practice shown", "Quiz next week"]);
  assert.equal(course.assignments.find((a) => a.kind === "test")?.test?.status, "upcoming");
  assert.deepEqual(course.resources?.map((r) => r.title), ["Notes"]);
  assert.deepEqual(course.pinned, []);
  // Headings and text (U2): shown ones in shown units only.
  // Links and files (U3) too, with the address students open.
  assert.deepEqual(course.notes?.map((n) => [n.kind, n.title, n.startsOn]), [
    ["heading", "Week 1", "2027-01-04"],
    ["link", "Gas sim", null],
  ]);
  assert.equal(course.notes?.find((n) => n.kind === "link")?.url, "https://phet.colorado.edu/x");
  assert.ok(course.assignments.every((a) => !a.answered && a.inProgressAttemptId === null));
  // Period 2 sees its own row only.
  assert.deepEqual(previewCourse(content(), "p2", now).assignments.map((a) => a.title), ["Practice other-period"]);
});
