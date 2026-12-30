import assert from "node:assert/strict";
import { test } from "node:test";
import { failedElsewhere, newerThanPage, rememberSaved, sendingElsewhere, sendsElsewhere, startSending, stopSending } from "../latest-grade";

const g = (points: number | null) => ({ points, comment: "", rows: [], rowComments: [], own: null });
const page = { own: 0 };
/** The page opened again. */
const later = { own: 0 };

test("a page read before the last save doesn't bring its older points back; one read after it is newer", () => {
  assert.equal(newerThanPage("a", 100), null);
  rememberSaved("a", g(2), 200, "me");
  assert.deepEqual(newerThanPage("a", 199)?.grade, g(2));
  assert.equal(newerThanPage("a", 199)?.by, "me");
  assert.equal(newerThanPage("a", 200), null);
  // Another answer is its own.
  assert.equal(newerThanPage("b", 199), null);
});

test("points on their way show wherever the page is opened, until they're in", () => {
  startSending("c", g(1), page);
  assert.deepEqual(newerThanPage("c", 9_999, "me"), { grade: g(1), by: "me" });
  assert.equal(sendingElsewhere("c", page), false);
  assert.equal(sendingElsewhere("c", later), true);
  rememberSaved("c", g(1), 300);
  const [mine, theirs] = [sendsElsewhere(page), sendsElsewhere(later)];
  stopSending("c");
  assert.equal(sendsElsewhere(page), mine);
  assert.equal(sendsElsewhere(later), theirs + 1);
  assert.equal(sendingElsewhere("c", later), false);
  assert.deepEqual(newerThanPage("c", 250)?.grade, g(1));
  assert.equal(newerThanPage("c", 300), null);
});

test("points that didn't save: the page opened again says so, unless they're there after all", () => {
  startSending("d", g(1), page);
  stopSending("d", { tried: g(1), message: "Couldn't save." });
  assert.equal(newerThanPage("d", 0), null);
  assert.equal(failedElsewhere("d", later, g(3)), "Couldn't save.");
  assert.equal(failedElsewhere("d", later, g(1)), null);
  // The page they were given on says it itself.
  assert.equal(failedElsewhere("d", page, g(3)), null);
  startSending("d", g(2), later);
  stopSending("d");
  assert.equal(failedElsewhere("d", page, g(3)), null);
});
