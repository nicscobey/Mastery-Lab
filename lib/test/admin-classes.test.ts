import assert from "node:assert/strict";
import test from "node:test";
import { classWords, moveSays, movedSays, movedToYouSays, needsTeacherSays, periodsAndStudents, teacherHas, type MovedClass } from "../admin-classes";

const c = (name: string, teacher = "Ms. Rivera") => ({ name, teacher });

test("a class, and what a teacher has", () => {
  assert.equal(periodsAndStudents({ periods: ["Period 3", "Period 2"], students: 58 }), "Periods 2 and 3 · 58 students");
  assert.equal(periodsAndStudents({ periods: ["Period 5"], students: 1 }), "Period 5 · 1 student");
  assert.equal(periodsAndStudents({ periods: [], students: 0 }), "No periods · 0 students");
  assert.equal(teacherHas({ id: "", name: "", classes: 0, students: 0 }), "No classes yet");
  assert.equal(teacherHas({ id: "", name: "", classes: 1, students: 28 }), "1 class, 28 students");
});

test("moving: before, after, and on the new teacher's Home", () => {
  assert.equal(classWords([c("Chemistry")]), "Chemistry");
  assert.equal(movedSays([c("Chemistry")], "Mr. Osei"), "Chemistry is now Mr. Osei’s.");
  assert.equal(movedSays([c("Chemistry"), c("Biology")], "Mr. Osei"), "2 classes are now Mr. Osei’s.");
  assert.equal(moveSays(1, ["Ms. Rivera"], "Mr. Osei")[2], "Ms. Rivera can’t open this class any more, and keeps a copy of the units and questions with no students.");
  assert.equal(moveSays(2, ["Ms. Rivera", "Mr. Duarte"], "Mr. Osei")[2], "Ms. Rivera and Mr. Duarte can’t open these classes any more, and keep a copy of the units and questions with no students.");
  const m = (from: string | null, by: string | null) => ({ from, by }) as MovedClass;
  assert.equal(movedToYouSays([m("Ms. Rivera", "Ms. Whitfield"), m("Ms. Rivera", "Ms. Whitfield")]), "Ms. Whitfield moved these from Ms. Rivera.");
  assert.equal(movedToYouSays([m(null, null)]), "The school office moved this.");
});

test("classes whose teacher can't sign in", () => {
  assert.deepEqual(needsTeacherSays([c("Physics", "Mr. Duarte")]), ["1 class needs a teacher.", "Mr. Duarte’s sign-in is off."]);
  assert.deepEqual(needsTeacherSays([c("Physics", "Mr. Duarte"), c("Biology", "Ms. Abbott")]), ["2 classes need a teacher.", "Sign-in is off for Mr. Duarte and Ms. Abbott."]);
});
