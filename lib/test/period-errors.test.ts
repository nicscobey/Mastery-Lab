// Archiving and reopening a period: database refusals in teacher wording.
import test from "node:test";
import assert from "node:assert/strict";
import { explain } from "../db-errors";

const db = (message: string, code = "23514") => ({ code, message });

test("archiving with a graded deadline still ahead says why and when it'll work", () => {
  for (const message of [
    "mastery_lab: a live graded assignment in this class still has a deadline in the future",
    "mastery_lab: cannot archive a class while a live graded assignment has a deadline in the future",
  ]) {
    const text = explain(db(message));
    assert.match(text, /^A graded practice in this period still has a deadline/);
    assert.match(text, /once every deadline has passed\.$/);
  }
});

test("already archived / not archived", () => {
  assert.equal(explain(db("mastery_lab: class is already archived", "22023")), "This period is already archived.");
  assert.equal(explain(db("mastery_lab: class is not archived", "22023")), "This period isn't archived.");
});

test("reopening with a short question pool says what to do", () => {
  const text = explain(
    db("mastery_lab: cannot unarchive class; assignment(s) {0c9c1c8e-1111-4222-8333-444455556666} fail the question-pool requirement"),
  );
  assert.match(text, /^This period can't be reopened: a practice in it no longer has 10 active questions/);
  assert.doesNotMatch(text, /assignment|class;|[0-9a-f]{8}-/);
});

test("someone else's period is refused plainly", () => {
  assert.equal(explain(db("permission denied", "42501")), "You don't have permission to do that.");
});

test("students tab refusals (phase 4) in teacher wording", () => {
  const say = (m: string) => explain(db(`mastery_lab: ${m}`, "22023"));
  assert.equal(
    say("student is already in another period of this class"),
    "This student is already in another period of this class. To switch them, use Change period on their page.",
  );
  assert.equal(say("the new period is archived"), "That period is archived. Reopen it first, or choose another.");
  assert.equal(say("student is already in that period"), "This student is already in that period.");
  assert.equal(say("extra time must be from 1.25x to 3x in steps of 0.25"), "Choose None, 1.5× or 2×.");
});

test("moving Due past Grade locks (or the opening past it) says what to change first", () => {
  const due = explain(db('new row for relation "assignments" violates check constraint "assignments_lock_after_due"'));
  assert.match(due, /^Due can't be after Grade locks\./);
  assert.match(due, /move Grade locks later \(or clear it\), then change Due\.$/);
  const open = explain(db('new row for relation "assignments" violates check constraint "assignments_lock_after_open"'));
  assert.match(open, /^Grade locks has to be after the practice opens\./);
});
