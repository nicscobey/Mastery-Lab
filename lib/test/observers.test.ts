import assert from "node:assert/strict";
import { test } from "node:test";
import {
  andNames, byStudent, checkList, closestStudent, distance, filterObservers, followedNames, inviteMessage, invitationsCsv, readCode, readList, readRelation, safeJoinPath, spacedCode, statusOf,
  type Fix, type MadeInvitation, type OfficeObserver, type OfficeStudent,
} from "@/lib/observers";

const NOW = Date.parse("2026-11-17T18:00:00Z");
const observer = (o: Partial<OfficeObserver>): OfficeObserver => ({ kind: "joined", id: "o", name: "Dana Park", email: "dana@mail.test", at: "2026-11-03T18:00:00Z", expiresAt: null, differentEmail: false, canLink: true, students: [{ studentId: "kim", lineId: null, name: "Kim Park", relation: null }], ...o });
const made = (o: Partial<MadeInvitation>): MadeInvitation => ({ id: "i", name: "Dana Park", email: "dana@mail.test", code: "K7MP3XRT", expiresAt: "2026-12-17T20:00:00Z", students: ["Kim Park", "Leo Park"], waiting: [], ...o });
const students: OfficeStudent[] = [
  { id: "kim", name: "Kim Park", email: "kim.park@school.test" },
  { id: "leo", name: "Leo Park", email: "leo.park@school.test" },
  { id: "dev", name: "Devon Hall", email: "devon.hall@school.test" },
  { id: "old", name: "No Email", email: null },
];

test("where an invitation stands", () => {
  assert.equal(statusOf(observer({}), NOW), "joined");
  assert.equal(statusOf(observer({ differentEmail: true }), NOW), "check");
  assert.equal(statusOf(observer({ kind: "invited", expiresAt: "2026-12-12T00:00:00Z" }), NOW), "waiting");
  assert.equal(statusOf(observer({ kind: "invited", expiresAt: "2026-11-09T00:00:00Z" }), NOW), "expired");
});

test("the list: filters and search, by observer or student", () => {
  const list = [observer({ id: "a" }), observer({ id: "b", name: "Luis Ruiz", email: null, kind: "invited", expiresAt: "2026-11-01T00:00:00Z", students: [{ studentId: null, lineId: "x", name: "ana@school.test", relation: null }] }), observer({ id: "c", name: "Mina Cho", differentEmail: true })];
  const ids = (f: Parameters<typeof filterObservers>[1], q = "") => filterObservers(list, f, q, NOW).map((o) => o.id).join("");
  assert.equal(ids("all"), "abc");
  assert.equal(ids("joined"), "a");
  assert.equal(ids("waiting"), "");
  assert.equal(ids("fix"), "bc");
  assert.equal(ids("all", " ANA@SCHOOL"), "b");
  assert.equal(ids("all", "kim"), "ac");
});

test("codes: typed any way, and only a code", () => {
  assert.equal(readCode(" k7mp-3xrt "), "K7MP3XRT");
  assert.equal(readCode("K7MP 3XR"), null);
  assert.equal(readCode(""), null);
  assert.equal(spacedCode("K7MP3XRT"), "K7MP 3XRT");
  assert.equal(safeJoinPath("/join/K7MP3XRT"), "/join/K7MP3XRT");
  for (const bad of ["//evil.test", "/join/../admin", "/join/K7MP3XRT?x", "https://evil.test/join/K7MP3XRT", null, 3]) assert.equal(safeJoinPath(bad), null);
});

test("names and the message to send", () => {
  assert.equal(andNames(["Kim", "Leo", "Mia"]), "Kim, Leo and Mia");
  assert.equal(followedNames(made({})), "Kim and Leo");
  assert.equal(followedNames(made({ waiting: ["new@school.test"] })), "your students");
  assert.equal(followedNames({ students: [], waiting: 1 }), "your student");
  assert.match(inviteMessage(made({}), "https://x.test"), /follow Kim and Leo in STEMwise.*https:\/\/x\.test\/join\/K7MP3XRT\. It works once, until December 17\.$/);
});

test("letters go by the student's last name; the list is safe to open in a spreadsheet", () => {
  const list = [made({ id: "1", students: ["Ana Ruiz"] }), made({ id: "2", students: ["Zoe Adams"] }), made({ id: "3", students: [], waiting: ["b@school.test"] })];
  assert.deepEqual(byStudent(list).map((i) => i.id), ["2", "3", "1"]);
  const csv = invitationsCsv([made({ name: '=HYPERLINK("x")', students: ["Kim, Park"] })], "https://x.test");
  assert.match(csv, /"'=HYPERLINK\(""x""\)",dana@mail\.test,"Kim, Park",https:\/\/x\.test\/join\/K7MP3XRT,K7MP 3XRT,December 17/);
});

test("the school's list: headings in any order, or none", () => {
  const a = readList("Parent Name,Parent Email,Student Email\nDana Park, DANA@mail.test ,Kim.Park@school.test\n\n");
  assert.deepEqual(a.rows, [{ line: 2, studentEmail: "kim.park@school.test", name: "Dana Park", email: "dana@mail.test", relationship: "" }]);
  const b = readList("kim.park@school.test,Dana Park,dana@mail.test");
  assert.deepEqual(b.rows, [{ line: 1, studentEmail: "kim.park@school.test", name: "Dana Park", email: "dana@mail.test", relationship: "" }]);
  assert.match(readList("Color,Size\nred,3").problem!, /headings/);
  assert.match(readList("").problem!, /empty/);
  assert.match(readList("Student email,Observer name,Observer email").problem!, /no lines/);
});

test("the check: one invitation an observer, accounts they have, students still to sign in", () => {
  const { rows } = readList(
    ["Student email,Observer name,Observer email", "kim.park@school.test,Dana Park,dana@mail.test", "leo.park@school.test,Dana Park,dana@mail.test", "kim.park@school.test,Rob Hall,", "devon.hall@school.test,Rob Hall,", "leo.park@school.test,Luis Ruiz,luis@mail.test", "brand.new.student@school.test,Sara Marsh,sara@mail.test", "kim.park@school.test,Dana Park,dana@mail.test"].join("\n"),
  );
  const c = checkList(rows!, students, new Set(["luis@mail.test"]));
  assert.deepEqual(c.toFix, []);
  assert.deepEqual(c.invitations.map((i) => [i.name, i.students, i.waiting]), [
    ["Dana Park", ["kim", "leo"], []],
    ["Rob Hall", ["kim"], []],
    ["Rob Hall", ["dev"], []],
    ["Sara Marsh", [], ["brand.new.student@school.test"]],
  ]);
  assert.deepEqual(c.existing.map((i) => i.name), ["Luis Ruiz"]);
  assert.deepEqual(c.notYet, ["brand.new.student@school.test"]);
});

test("lines to fix: a slip in the address suggests the student; each can be fixed or skipped", () => {
  const { rows } = readList(
    ["Student email,Observer name,Observer email", "devon.hal@school.test,Rob Hall,rob@mail.test", ",No Student,x@mail.test", "kim.park@school.test,,y@mail.test", "kim.park@school.test,Bad Mail,not-an-email", "kim.park@school.test,Kim Herself,kim.park@school.test", "kim@home.test,Wrong Place,z@mail.test"].join("\n"),
  );
  const c = checkList(rows!, students, new Set());
  assert.deepEqual(c.toFix.map((l) => [l.line, l.problem, l.closest?.name ?? null]), [
    [2, "no_student", "Devon Hall"],
    [3, "no_student_email", null],
    [4, "no_name", null],
    [5, "bad_email", null],
    [6, "own_email", null],
    [7, "no_student", null],
  ]);
  const fixes = new Map<number, Fix>([[2, { student: students[2] }], [3, { student: students[0] }], [4, "skip"], [5, "skip"], [6, "skip"], [7, "waiting"]]);
  const d = checkList(rows!, students, new Set(), fixes);
  assert.deepEqual(d.toFix, []);
  assert.deepEqual(d.invitations.map((i) => [...i.students, ...i.waiting]), [["dev"], ["kim"], ["kim@home.test"]]);
});

test("the closest student: a letter or two off, and only when it's one student", () => {
  assert.equal(distance("abc", "abd"), 1);
  assert.equal(distance("abc", "xyzabc"), 3);
  assert.equal(distance("abc", "abcdefgh"), 4);
  assert.equal(closestStudent("leo.prk@school.test", students)?.id, "leo");
  assert.equal(closestStudent("someone.else@school.test", students), null);
  const twins = [{ id: "1", name: "A", email: "ana1@s.test" }, { id: "2", name: "B", email: "ana2@s.test" }];
  assert.equal(closestStudent("ana3@s.test", twins), null);
});

test("more students than one invitation holds is a line to fix", () => {
  const many = Array.from({ length: 21 }, (_, i) => ({ id: `s${i}`, name: `S ${i}`, email: `student${String(i).padStart(4, "0")}@school.test` }));
  const c = checkList(many.map((s, i) => ({ line: i + 2, studentEmail: s.email, name: "Dana", email: "dana@mail.test", relationship: "" })), many, new Set());
  assert.equal(c.invitations[0].students.length, 20);
  assert.deepEqual(c.toFix.map((l) => l.problem), ["too_many"]);
});

test("who they are to the student: as the list says, or chosen; never guessed", () => {
  assert.deepEqual(["Parent or guardian", "MOTHER", "parent/guardian", "Tutor", "other"].map(readRelation), ["guardian", "guardian", "guardian", "tutor", "tutor"]);
  assert.deepEqual(["Aunt", "Grandmother", "", "parent's friend"].map(readRelation), [null, null, null, null]);
  const { rows } = readList(
    ["Student email,Relationship to student,Observer name,Observer email", "kim.park@school.test,Parent,Dana Park,dana@mail.test", "kim.park@school.test,,Rob Hall,rob@mail.test", "leo.park@school.test,Aunt,Mina Cho,mina@mail.test", "leo.park@school.test,Tutor,Dana Park,dana@mail.test"].join("\n"),
  );
  const c = checkList(rows!, students, new Set());
  assert.deepEqual(c.invitations.map((i) => [i.name, i.relation]), [["Dana Park", "guardian"], ["Rob Hall", null]]);
  assert.equal(c.unsaid, 1);
  assert.deepEqual(c.toFix.map((l) => [l.line, l.problem]), [[4, "bad_relation"], [5, "two_relations"]]);
  // One answer for the lines that don't say, one for the word that isn't known.
  const d = checkList(rows!, students, new Set(), new Map([[5, "skip"]]), new Map([[4, "tutor"]]), "guardian");
  assert.deepEqual(d.invitations.map((i) => [i.name, i.relation]), [["Dana Park", "guardian"], ["Rob Hall", "guardian"], ["Mina Cho", "tutor"]]);
  assert.deepEqual([d.unsaid, d.toFix.length], [0, 0]);
  // Someone's one line says and the other doesn't: ask, don't assume.
  const two = readList("kim.park@school.test,Dana Park,dana@mail.test,Parent\nleo.park@school.test,Dana Park,dana@mail.test,").rows!;
  assert.equal(checkList(two, students, new Set()).unsaid, 1);
  assert.deepEqual(checkList(two, students, new Set(), new Map(), new Map(), "tutor").toFix.map((l) => l.problem), ["two_relations"]);
});
