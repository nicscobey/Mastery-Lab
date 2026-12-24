import assert from "node:assert/strict";
import test from "node:test";
import { calledName, changeText, inStemwise, kindWord, periodList, turnOffSays } from "../admin-people";

const row = { names: [] as string[], classes: 0, students: 0 };

test("what someone has in STEMwise, on their row", () => {
  assert.equal(inStemwise({ ...row, kind: "teacher", classes: 1, students: 61 }), "1 class, 61 students");
  assert.equal(inStemwise({ ...row, kind: "teacher", classes: 3, students: 1200 }), "3 classes, 1,200 students");
  assert.equal(inStemwise({ ...row, kind: "teacher" }), "No classes yet");
  assert.equal(inStemwise({ ...row, kind: "student", names: ["Algebra 2", "Chemistry"] }), "Algebra 2, Chemistry");
  assert.equal(inStemwise({ ...row, kind: "student" }), "Not in a class");
  assert.equal(inStemwise({ ...row, kind: "observer", names: ["Kim Park", "Leo Park"] }), "Follows Kim Park and Leo Park");
});

test("what someone is, never 'parent'", () => {
  assert.equal(kindWord({ kind: "teacher", admin: true }), "Teacher and admin");
  assert.equal(kindWord({ kind: "teacher", admin: true, teaches: false }), "School admin");
  assert.equal(kindWord({ kind: "observer", admin: false }), "Observer");
});

test("periods are short, other labels stay", () => {
  assert.equal(periodList(["Period 2", "Period 3"]), "2, 3");
  assert.equal(periodList(["Block A", "Period"]), "Block A, Period");
});

test("a name with a title keeps it", () => {
  assert.equal(calledName("Kim Park"), "Kim");
  assert.equal(calledName("Ms. Elena Rivera"), "Ms. Rivera");
  assert.equal(calledName("Dr Osei"), "Dr Osei");
  assert.equal(calledName("Ms."), "Ms.");
});

test("turning off sign-in says what happens to this person", () => {
  const link = (name: string) => ({ id: name, name, since: "" });
  const none = { name: "Kim Park", teaches: [], observers: [], follows: [] };
  assert.deepEqual(turnOffSays({ ...none, observers: [link("Alex Park")] }, "Kim"), [
    "Kim is signed out everywhere and can’t sign back in.",
    "Kim’s work and scores are kept, and teachers still see them.",
    "Alex Park, who follows Kim, can still see Kim’s grades.",
  ]);
  assert.match(turnOffSays({ ...none, teaches: [{ courseId: "c", name: "Chemistry", periods: [], students: 2 }] }, "Kim")[1], /^The classes stay open/);
  assert.equal(turnOffSays({ ...none, follows: [link("Kim Park")] }, "Alex")[1], "Kim Park isn’t affected.");
});

test("each change by an admin reads as a sentence", () => {
  const c = (kind: string, detail = {}) => changeText({ at: "", by: null, kind, detail });
  assert.equal(c("name", { from: "Kimberly Park", to: "Kim Park" }), "Name changed from Kimberly Park to Kim Park");
  assert.equal(c("observer_removed", { name: "Alex Park" }), "Observer removed: Alex Park");
  for (const kind of ["invited", "sign_in_off", "sign_in_on", "signed_out", "admin_on", "admin_off"]) assert.notEqual(c(kind), "Changed");
});
