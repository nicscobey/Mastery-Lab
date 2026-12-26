import assert from "node:assert/strict";
import { test } from "node:test";
import { FIRST_VERSION_IDS } from "../first-versions";
import { getLab, labsForPicker } from "../registry";

test("first versions: every one is in the catalog, Coming soon, with a teacher's Preview", () => {
  for (const id of FIRST_VERSION_IDS) {
    const lab = getLab(id);
    assert.ok(lab, id);
    assert.equal(lab.status, "coming_soon", `${id}: students must not see it`);
    assert.equal(lab.preview, true, id);
    assert.ok(lab.summary && lab.teacherSummary.startsWith("First version.") && lab.standards.length > 0, id);
    assert.doesNotMatch(JSON.stringify(lab), /master/i, id);
  }
});

test("first versions: labs students can use still come first in the picker", () => {
  assert.equal(labsForPicker("chemistry", false)[0].id, "titration");
});
