import assert from "node:assert/strict";
import test from "node:test";
import { feedbackByVersion } from "@/lib/hand-in/feedback";
import { bakedRows, safeFileName, uniqueNames } from "@/lib/hand-in/download";

test("file names drop characters some computers refuse, and are never empty", () => {
  assert.equal(safeFileName('Ana: "Cell" diagram / v2?'), "Ana Cell diagram v2");
  assert.equal(safeFileName("..hidden"), "hidden");
  assert.equal(safeFileName("  ***  "), "Hand-in");
  assert.equal(safeFileName("x".repeat(200)).length, 80);
  assert.equal(safeFileName("José Núñez - Célula"), "José Núñez - Célula");
});

test("two students with the same name get different files in the zip", () => {
  assert.deepEqual(uniqueNames(["Ana - T.pdf", "Ben - T.pdf", "ana - T.pdf", "Ana - T.pdf"]), ["Ana - T.pdf", "Ben - T.pdf", "ana - T (2).pdf", "Ana - T (3).pdf"]);
});

test("feedback: only shown scores are kept; numbers from the database become numbers", () => {
  const rows = [
    { version_id: "v2", version: 2, released: false },
    {
      version_id: "v1",
      version: 1,
      released: true,
      total: "8.50",
      points: "10",
      detail: { rubric: { name: "Cell", scoring: "points", rows: [{ title: "Labels", kind: "points", points: 4 }] }, sets_score: true, show_total: true, earned: [3.5], comments: ["Close"] },
      note: "Nice",
      graded_at: "2026-12-01T10:00:00Z",
      marks: [{ id: "m", page: 1, kind: "comment", color: "red", shape: { x: 0.1, y: 0.2 }, body: null, number: 1 }],
    },
    // Shown but not graded (can't happen; left off to be safe).
    { version_id: "v0", released: true, total: null },
  ];
  const f = feedbackByVersion(rows);
  assert.deepEqual([...f.keys()], ["v1"]);
  const v1 = f.get("v1")!;
  assert.equal(v1.total, 8.5);
  assert.equal(v1.points, 10);
  assert.equal(v1.detail!.rubric.rows[0].title, "Labels");
  assert.deepEqual(bakedRows(v1.detail!.rubric, v1.detail!.earned, v1.detail!.comments), [{ title: "Labels", score: "3.5 / 4", comment: "Close" }]);
  assert.equal(v1.marks[0].body, "");
  assert.equal(feedbackByVersion(null).size, 0);
});
