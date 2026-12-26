// Schools: the menu, the color, the choices (lib/schools.ts), and what STEMwise staff read (lib/staff.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { SCHOOL_COLORS, STEMWISE_NAVY, choiceChanges, classesText, colorFrom, fileSpace, firstLetter, hasSchoolMenu, lateFor, lateKind, lateText, lookFor, roleThere, toMySchools, usedColor, whiteOn, type SchoolChoices } from "../schools";
import { adminsText, domainsFrom, domainsText, helpFrom, recordText, schoolNeeds, schoolStatus, spaceUsed, type StaffSchool } from "../staff";

const school = { id: "a", name: "Oakridge High School", short: "", color: null, logo: null, practice: false };

test("the Schools menu is only for people with somewhere else to go", () => {
  const one = toMySchools({ school, teacher: true, schools: [{ ...school, teacher: true }] });
  assert.equal(one.school?.short, "Oakridge High School");
  assert.equal(hasSchoolMenu(one), false);
  assert.equal(hasSchoolMenu({ ...one, staff: true }), true);
  assert.equal(hasSchoolMenu({ ...one, schools: [...one.schools, { ...one.schools[0], id: "b" }] }), true);
  assert.equal(hasSchoolMenu(toMySchools(null)), false);
  const at = { school, isParent: false, isTeacher: false, isAdmin: false, isOffice: false };
  assert.equal(lookFor(at), school);
  assert.equal(lookFor({ ...at, isParent: true }), null);
  assert.equal(lookFor({ ...at, isParent: true, isTeacher: true }), school);
  assert.equal(roleThere({ teacher: true, admin: true, office: false }), "Teacher and admin");
  assert.equal(roleThere({ teacher: false, admin: false, office: true }), "School office");
});

test("white words are easy to read on every school's color", () => {
  for (const c of [...SCHOOL_COLORS.map((x) => x.value), "#ffffff", "#ffff00", "#000000"]) assert.ok(whiteOn(usedColor(c)) >= 7, c);
  // A dark enough color stays exactly as picked, and STEMwise's navy is what no color means.
  assert.equal(usedColor("#6b1a2b"), "#6b1a2b");
  assert.equal(usedColor(null), STEMWISE_NAVY);
  assert.equal(colorFrom(" 6B1A2B "), "#6b1a2b");
  assert.equal(colorFrom("maroon"), null);
  assert.equal(firstLetter("  éclair High"), "É");
  assert.equal(firstLetter(""), "S");
});

test("late work: none is the same as no rule, and full credit is 0% off", () => {
  const off = { late_percent: 10, late_interval: "day" as const, lowest_percent: 50 };
  for (const kind of ["full", "off", "none"] as const) assert.equal(lateKind(lateFor(kind, null)), kind);
  assert.equal(lateFor("off", off), off);
  assert.equal(lateText(null), "No credit until the teacher changes it");
  assert.equal(lateText({ ...off, late_percent: 0 }), "Full credit, marked Late");
  assert.equal(lateText(off), "10% off for each day late, never below 50%");
  const c: SchoolChoices = { late: null, late_fixed: false, comparison_on: true, comparison_fixed: false, after_close_on: false, after_close_fixed: false, games_on: true, games_fixed: false, observers_on: true, teachers_make_classes: false };
  assert.equal(choiceChanges(c, { ...c }), 0);
  assert.equal(choiceChanges(c, { ...c, late: { ...off, late_percent: 100 } }), 0);
  assert.equal(choiceChanges(c, { ...c, late: off, late_fixed: true, games_on: false }), 3);
});

test("the classes a change reaches, with the rest counted", () => {
  const list = [
    { choice: "late" as const, courseId: "1", className: "Biology", teacher: "Mr. Osei" },
    { choice: "late" as const, courseId: "2", className: "Physics", teacher: "" },
    { choice: "late" as const, courseId: "3", className: "Marine Biology", teacher: "Mr. Osei" },
  ];
  assert.equal(classesText(list), "Biology and Marine Biology (Mr. Osei), Physics (no teacher yet)");
  assert.equal(classesText(list, 1), "Biology (Mr. Osei), and 2 more");
});

const s: StaffSchool = {
  ...school, slug: "oakridge", timeZone: "America/Los_Angeles", emailDomains: [], agreement: null, openedAt: null, off: null, mine: false,
  admins: [], invited: [], teachers: 0, students: 0, people: 0, classes: 0, lastUsed: null, bytes: 0,
};

test("staff: what a school needs before it opens, and who runs it", () => {
  assert.equal(schoolStatus(s), "Not open yet");
  assert.equal(schoolNeeds(s).length, 2);
  const open = { ...s, openedAt: "2026-12-01", mine: true };
  assert.deepEqual(schoolNeeds(open), []);
  assert.equal(schoolStatus(open), "Your school");
  assert.equal(schoolStatus({ ...open, off: { at: "2026-12-02", reason: "Moved" } }), "Turned off");
  assert.equal(adminsText(s), "None yet");
  assert.equal(adminsText({ admins: [], invited: [{ id: "1", email: "tran@lake.test", until: "" }] }), "tran@lake.test, invited");
  const admin = (name: string, me = false) => ({ name, email: "", me, lastHere: null });
  assert.equal(adminsText({ admins: [admin("Nic", true), admin("Ms. Whitfield")], invited: [] }), "Ms. Whitfield, you");
  assert.equal(adminsText({ admins: [admin("Nic", true)], invited: [] }), "You");
});

test("staff: space, the record, and what schools pass on", () => {
  assert.equal(spaceUsed(0).label, "0 GB of 1 GB used");
  assert.deepEqual([spaceUsed(5e8).percent, spaceUsed(5e8).full, spaceUsed(8e8).full, spaceUsed(3e9).percent], [50, false, true, 100]);
  assert.equal(fileSpace(4e8), "0.4 GB");
  assert.equal(recordText({ what: "turned_off", school: "Oakridge", detail: { reason: "Closed" } }), "Turned off Oakridge: Closed");
  assert.equal(recordText({ what: "staff_added", school: null, detail: { name: "Kai" } }), "Added Kai to STEMwise staff");
  assert.equal(helpFrom({ role: "admin", school: "Oakridge" }), "From an admin at Oakridge");
  assert.equal(helpFrom({ role: "office", school: "Oakridge" }), "From the school office at Oakridge");
  assert.deepEqual(domainsFrom("@Oakridge.org,  students.oakridge.org"), ["oakridge.org", "students.oakridge.org"]);
  assert.equal(domainsText(["oakridge.org"]), "@oakridge.org");
});
