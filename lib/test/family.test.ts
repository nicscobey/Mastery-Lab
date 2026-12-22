import test from "node:test";
import assert from "node:assert/strict";
import { familyKindWord, splitDue, type FamilyDueItem } from "@/lib/family-view";

const item = (id: string, at: string, endsAt: string | null = null, kind: FamilyDueItem["kind"] = "practice"): FamilyDueItem => ({
  kind, id, title: id, courseId: "c", className: "Chem", period: "P1", at, endsAt,
});

test("splitDue: coming soonest first, past latest first; a quiz that has opened but not closed is still coming", () => {
  const now = new Date("2027-01-10T12:00:00Z");
  const due = [
    item("later", "2027-01-14T12:00:00Z"),
    item("yesterday", "2027-01-09T12:00:00Z"),
    item("soon", "2027-01-11T12:00:00Z"),
    item("last-week", "2027-01-04T12:00:00Z"),
    item("quiz-open", "2027-01-10T08:00:00Z", "2027-01-10T20:00:00Z", "quiz"),
    item("quiz-closed", "2027-01-09T08:00:00Z", "2027-01-09T09:00:00Z", "quiz"),
  ];
  const { coming, past } = splitDue(due, now);
  assert.deepEqual(coming.map((d) => d.id), ["quiz-open", "soon", "later"]);
  assert.deepEqual(past.map((d) => d.id), ["yesterday", "quiz-closed", "last-week"]);
});

test("familyKindWord: plain words for every kind", () => {
  assert.deepEqual((["practice", "lab", "video", "handin", "quiz", "test"] as const).map(familyKindWord), ["Practice", "Lab", "Video", "Hand-in", "Quiz", "Test"]);
});
