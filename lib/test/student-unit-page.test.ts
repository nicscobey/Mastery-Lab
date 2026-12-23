import assert from "node:assert/strict";
import test from "node:test";
import { classStops, neighbors, statusWord, upNext, type Stop, type WorkLike } from "../student-unit-page";

const NOW = new Date("2027-01-12T15:00:00Z");
const at = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000).toISOString();
const work = (title: string, over: Partial<WorkLike> = {}): WorkLike => ({
  id: title,
  kind: "practice",
  title,
  dueAt: null,
  state: "open",
  answered: false,
  unitId: "u1",
  position: 0,
  ...over,
});

test("Up next: due soonest first, then recent misses, then work with no due date; at most 3", () => {
  const list = [
    work("No date", { position: 1 }),
    work("Friday", { dueAt: at(72) }),
    work("Tomorrow", { dueAt: at(20) }),
    work("Missed yesterday", { dueAt: at(-20), state: "past_due" }),
    work("Done tomorrow", { dueAt: at(20), state: "done" }),
  ];
  assert.deepEqual(upNext(list, NOW).map((a) => a.title), ["Tomorrow", "Friday", "Missed yesterday"]);
  assert.deepEqual(upNext(list, NOW, 5).map((a) => a.title), ["Tomorrow", "Friday", "Missed yesterday", "No date"]);
});

test("Up next: misses more than a week back and finished work stay out", () => {
  const list = [work("Old miss", { dueAt: at(-24 * 9), state: "past_due" }), work("Finished", { state: "done" })];
  assert.deepEqual(upNext(list, NOW), []);
});

test("status words", () => {
  assert.equal(statusWord({ state: "done", answered: true }), "Done");
  assert.equal(statusWord({ state: "past_due", answered: false }), "Missing");
  assert.equal(statusWord({ state: "past_due", answered: true }), "Late");
  assert.equal(statusWord({ state: "open", answered: false }), "Not started");
  assert.equal(statusWord({ state: "open", answered: true }), null, "in progress: the row's own line says how far");
});

const stop = (key: string, unitId: string | null, position: number): Stop => ({ key, title: key, kind: "Practice", href: `/${key}`, unitId, position });

test("Next and Previous follow the teacher's order and cross units; no-unit work comes last", () => {
  const units = [
    { id: "u2", position: 2 },
    { id: "u1", position: 1 },
  ];
  const stops = classStops(units, [stop("b2", "u2", 2), stop("loose", null, 0), stop("a1", "u1", 1), stop("b1", "u2", 1), stop("a2", "u1", 5)]);
  assert.deepEqual(stops.map((s) => s.key), ["a1", "a2", "b1", "b2", "loose"]);
  const middle = neighbors(stops, "a2")!;
  assert.equal(middle.previous?.key, "a1");
  assert.equal(middle.next?.key, "b1", "crosses into the next unit");
  assert.equal(neighbors(stops, "a1")!.previous, null);
  assert.equal(neighbors(stops, "loose")!.next, null);
  assert.equal(neighbors(stops, "nowhere"), null);
});

test("excused work says so, not Done or Missing", () => {
  assert.equal(statusWord({ state: "done", answered: false, excused: true }), "Excused");
});
