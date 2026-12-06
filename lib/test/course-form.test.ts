// The class form shows the saved values after a save (app/ui/course-forms.tsx).
import test from "node:test";
import assert from "node:assert/strict";
import { courseFormDefaults } from "../course-form";

const loaded = { name: "Chemistry", subject: "chemistry", schoolYear: "2026-27" };

test("before any submit, the form shows the class as loaded", () => {
  assert.deepEqual(courseFormDefaults(undefined, loaded).values, loaded);
});

test("after a save, it shows the saved values, and a changed value gives a new key (so the fields remount)", () => {
  const saved = { name: "Honors Chemistry", subject: "biology", schoolYear: "2027-28" };
  const after = courseFormDefaults(saved, loaded);
  assert.deepEqual(after.values, saved);
  assert.notEqual(after.key, courseFormDefaults(undefined, loaded).key);
  // Only the subject changed: still a new key.
  assert.notEqual(
    courseFormDefaults({ ...loaded, subject: "physics" }, loaded).key,
    courseFormDefaults(undefined, loaded).key,
  );
});

test("after an error, it shows what was typed", () => {
  const typed = { name: "", subject: "math", schoolYear: "2026-28" };
  assert.deepEqual(courseFormDefaults(typed, loaded).values, typed);
});

test("the same values give the same key (nothing remounts needlessly)", () => {
  assert.equal(courseFormDefaults({ ...loaded }, loaded).key, courseFormDefaults(undefined, loaded).key);
});
