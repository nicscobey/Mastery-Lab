// Teacher addresses under a class (lib/paths.ts).
import test from "node:test";
import assert from "node:assert/strict";
import {
  classStudentsPath,
  classMaterialsPath,
  classUnitsPath,
  labActivityPath,
  managePeriodsPath,
  newPracticePath,
  newQuestionPath,
  newSkillPath,
  practiceEditPath,
  practicePath,
  practicePeriodPath,
  practicePreviewPath,
  practiceStudentPath,
  questionEditPath,
  skillEditPath,
  skillImportPath,
  studentPath,
} from "../paths";

test("practice lives under its class", () => {
  assert.equal(practicePath("c", "r"), "/classes/c/practice/r");
  assert.equal(practiceEditPath("c", "r"), "/classes/c/practice/r/edit");
  assert.equal(practicePeriodPath("c", "r", "p"), "/classes/c/practice/r/periods/p");
  assert.equal(practiceStudentPath("c", "r", "p", "s"), "/classes/c/practice/r/periods/p/students/s");
});

test("optional parts become a query only when given", () => {
  assert.equal(practicePreviewPath("c", "r"), "/classes/c/practice/r/preview");
  assert.equal(practicePreviewPath("c", "r", "a"), "/classes/c/practice/r/preview?assignment=a");
  assert.equal(newPracticePath("c"), "/classes/c/practice/new");
  assert.equal(newPracticePath("c", null), "/classes/c/practice/new");
  assert.equal(newPracticePath("c", "u"), "/classes/c/practice/new?unit=u");
  assert.equal(newSkillPath("c", "u"), "/classes/c/skills/new?unit=u");
  assert.equal(classUnitsPath("c"), "/classes/c/units");
  assert.equal(classMaterialsPath("c"), "/classes/c/materials");
  assert.equal(classMaterialsPath("c", { kind: "skills" }), "/classes/c/materials?kind=skills");
  assert.equal(classMaterialsPath("c", { show: "hidden", unit: "none", q: "a b" }), "/classes/c/materials?q=a+b&show=hidden&unit=none");
  assert.equal(labActivityPath("c", "a"), "/classes/c/labs/a");
  assert.equal(labActivityPath("c", "a", "p"), "/classes/c/labs/a?period=p");
  assert.equal(skillImportPath("c"), "/classes/c/skills/import");
  assert.equal(skillImportPath("c", "k"), "/classes/c/skills/import?skill=k");
});

test("skill pages and questions under the class they're opened from", () => {
  assert.equal(skillEditPath("c", "k"), "/classes/c/skills/k/edit");
  assert.equal(newQuestionPath("c", "k"), "/classes/c/skills/k/questions/new");
  assert.equal(questionEditPath("c", "k", "q"), "/classes/c/skills/k/questions/q/edit");
});

test("Students tab, one student and Manage periods addresses", () => {
  assert.equal(classStudentsPath("c"), "/classes/c/students");
  assert.equal(classStudentsPath("c", "p"), "/classes/c/students?period=p");
  assert.equal(studentPath("c", "s"), "/classes/c/students/s");
  assert.equal(studentPath("c", "s", { period: "p", unit: "all" }), "/classes/c/students/s?period=p&unit=all");
  assert.equal(managePeriodsPath("c"), "/classes/c/periods");
});
