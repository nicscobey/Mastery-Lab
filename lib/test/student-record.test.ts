import assert from "node:assert/strict";
import { test } from "node:test";
import { attendanceTotals, classCounts, conductCounts, conductReports, conductTotal, dateEntries, dayText, didText, inSpan, OUTSIDE, recordLooks, throughText, toStudentRecord, type AbsenceKind, type MissedDay, type RawStudentRecord } from "@/lib/student-record";

const classes = ["English 10", "Chemistry", "History"].map((course, i) => ({ class_id: `c${i}`, course_id: `k${i}`, course, period: `Period ${i + 1}`, teacher: `Teacher ${i}` }));
let n = 0;
const entry = (on: string, cls: number, kind: AbsenceKind, over: Partial<RawStudentRecord["attendance"][number]> = {}) => ({ id: `a${++n}`, class_id: `c${cls}`, on, kind, excused: kind === "left" ? null : true, reason: "", place: kind === "left" ? ("nurse" as const) : null, ...over });
const raw = (over: Partial<RawStudentRecord> = {}): RawStudentRecord => ({
  reader: "guardian", source: "blackbaud", today: "2026-11-17", week_from: "2026-11-16", span: "semester", through: "2026-11-16", updated_at: "2026-11-17T15:40:00Z", failed: false, classes,
  attendance: [
    entry("2026-11-16", 2, "absent", { excused: false }),
    entry("2026-11-12", 1, "left"),
    entry("2026-11-10", 0, "tardy", { excused: false }),
    entry("2026-11-09", 1, "left", { place: "bathroom" }),
    ...[2, 0, 1].map((c) => entry("2026-10-06", c, "absent", { reason: "Ill" })),
    entry("2026-10-01", 0, "absent", { reason: "Ill" }),
    entry("2026-10-01", 1, "absent", { reason: "Ill" }),
  ],
  conduct: [
    { id: "r1", class_id: "c1", on: "2026-11-13", title: "Phone use", description: "", consequence: "Lunch detention" },
    { id: "r2", class_id: null, on: "2026-10-29", title: "Hallway", description: "", consequence: "" },
  ],
  ...over,
});
/** What the database sends a tutor. */
const forTutor = () => {
  const r = raw({ reader: "tutor" });
  delete r.conduct;
  for (const a of r.attendance) {
    delete a.reason;
    delete a.place;
  }
  return toStudentRecord(r);
};
const kim = toStudentRecord(raw());

test("totals: classes, days, unexcused, and where to", () => {
  assert.deepEqual(attendanceTotals(kim.attendance), {
    absent: { n: 6, unit: "classes", say: "on 3 days", bad: "1 unexcused" },
    tardy: { n: 1, unit: "time", say: "Last on Nov 10" },
    left: { n: 2, unit: "times", say: "1 bathroom, 1 nurse" },
  });
  assert.equal(attendanceTotals(forTutor().attendance).left.say, "Last on Nov 12");
  assert.deepEqual(attendanceTotals([]).absent, { n: 0, unit: "classes", say: "" });
  const week = attendanceTotals(inSpan(kim.attendance, kim, "week"));
  assert.deepEqual([week.absent.n, week.absent.unit, week.tardy.n, week.left.n], [1, "class", 0, 0]);
});

test("in each class: every class for attendance, only those with a report for conduct", () => {
  assert.deepEqual(classCounts(kim.classes, kim.attendance).map((c) => [c.name, c.absent, c.tardy, c.left]), [["English 10", 2, 1, 0], ["Chemistry", 2, 0, 2], ["History", 2, 0, 0]]);
  assert.deepEqual(conductCounts(kim.classes, kim.conduct!), [{ id: "c1", name: "Chemistry", n: 1 }, { id: OUTSIDE, name: "Outside class", n: 1 }]);
  assert.deepEqual(conductTotal(kim.conduct!), { n: 2, unit: "reports", say: "Last on Nov 13" });
  // Two periods of one course say which.
  const twice = kim.classes.map((c) => ({ ...c, course: "Lab" }));
  assert.deepEqual(classCounts(twice, []).map((c) => c.name), ["Lab, Period 1", "Lab, Period 2", "Lab, Period 3"]);
});

test("every date: newest first, a day out is one entry, and the filters", () => {
  const all = dateEntries(kim);
  assert.deepEqual(all.map((e) => [e.on, e.title, e.where, e.say]), [
    ["2026-11-16", "Absent", "History · Teacher 2 · Period 3", "Unexcused"],
    ["2026-11-12", "Left class: nurse", "Chemistry · Teacher 1 · Period 2", ""],
    ["2026-11-10", "Tardy", "English 10 · Teacher 0 · Period 1", "Unexcused"],
    ["2026-11-09", "Left class: bathroom", "Chemistry · Teacher 1 · Period 2", ""],
    ["2026-10-06", "Absent all day", "All 3 classes", "Excused: ill"],
    ["2026-10-01", "Absent from 2 classes", "English 10, Chemistry", "Excused: ill"],
  ]);
  assert.deepEqual(all.map((e) => e.bad), [true, false, false, false, false, false]);
  assert.deepEqual(dateEntries(kim, "absent", "c1").map((e) => [e.on, e.title]), [["2026-10-06", "Absent"], ["2026-10-01", "Absent"]]);
  assert.equal(dateEntries(kim, "left").length, 2);
  // A tutor's never says why or where.
  assert.deepEqual(new Set(dateEntries(forTutor()).flatMap((e) => [e.title, e.say])), new Set(["Absent", "Left class", "Tardy", "Absent all day", "Absent from 2 classes", "Excused", "Unexcused", ""]));
  assert.deepEqual([conductReports(kim).length, conductReports(kim, OUTSIDE)[0].id, conductReports(kim, "c0").length, conductReports(forTutor()).length], [2, "r2", 0, 0]);
});

test("needs a look: unexcused absences and conduct of the last week, no tardies or trips", () => {
  assert.deepEqual(recordLooks(kim).map((l) => [l.key, l.title, l.when]), [
    ["absent:2026-11-16:1", "Absent from History", "yesterday, Period 3"],
    ["conduct:r1", "Conduct report: phone use", "Fri, Nov 13"],
  ]);
  assert.deepEqual(recordLooks(forTutor()).map((l) => [l.type, l.type === "absent" && l.guardian]), [["absent", false]]);
  assert.deepEqual(recordLooks(toStudentRecord(raw({ today: "2026-11-24" }))).map((l) => l.type), []);
  const day = recordLooks(toStudentRecord(raw({ conduct: [], attendance: [0, 1, 2].map((c) => entry("2026-11-16", c, "absent", { excused: false })) })));
  assert.deepEqual(day.map((l) => [l.key, l.title, l.classId]), [["absent:2026-11-16:3", "Absent all day", null]]);
  assert.deepEqual(recordLooks(null), []);
});

test("days in words, the same in any time zone", () => {
  assert.equal(throughText("2026-11-16"), "Monday, Nov 16");
  // On a Monday, the last school day.
  assert.equal(throughText("2026-11-15"), "Friday, Nov 13");
  assert.equal(throughText("2026-11-14"), "Friday, Nov 13");
  assert.equal(dayText("2026-11-12", "2026-11-17"), "Thu, Nov 12");
});

test("what they missed: dated, assigned, or honestly nothing", () => {
  const d = (over: Partial<MissedDay>): MissedDay => ({ on: "2026-11-16", classId: "c1", week: null, dates: [], work: [], unit: "Moles", ...over });
  assert.equal(didText(d({ week: "Week 12", dates: ["Review day."] })), "Week 12. Review day.");
  assert.equal(didText(d({ work: [{ id: "w", title: "Set", dueAt: null }] })), "");
  assert.equal(didText(d({})), "No date or work was added for that day. The class is on Moles now.");
  assert.equal(didText(d({ unit: null })), "No date or work was added for that day.");
});
