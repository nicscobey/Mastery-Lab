// Show / hide on the Units list (lib/visibility.ts), U1.
import test from "node:test";
import assert from "node:assert/strict";
import { periodsLabel } from "@/lib/class-units";
import { eyeLabel, itemVisibility, showButtonLabel, unitVisibility } from "@/lib/visibility";

const now = new Date("2027-01-10T12:00:00Z");
const P = [
  { id: "p1", label: "Period 1" },
  { id: "p2", label: "Period 2" },
  { id: "p3", label: "Period 3" },
];
const past = "2027-01-09T12:00:00Z";
const later = "2027-01-12T15:00:00Z";
const row = (periodId: string, opensAt = past, archived = false) => ({ periodId, opensAt, archived });

test("no live row is hidden; archived rows and archived periods don't count", () => {
  assert.deepEqual(itemVisibility([], P, now, periodsLabel), { hidden: true, only: null, showsAt: null });
  assert.equal(itemVisibility([row("p1", past, true)], P, now, periodsLabel).hidden, true);
  assert.equal(itemVisibility([row("gone")], P, now, periodsLabel).hidden, true);
});

test("every period, now: shown with no words; some periods: Only …; all later: shows on the soonest", () => {
  assert.deepEqual(itemVisibility(P.map((p) => row(p.id)), P, now, periodsLabel), { hidden: false, only: null, showsAt: null });
  const some = itemVisibility([row("p3"), row("p2")], P, now, periodsLabel);
  assert.equal(some.only, periodsLabel(["Period 2", "Period 3"]));
  const dated = itemVisibility([row("p1", later), row("p2", "2027-01-11T08:00:00Z"), row("p3", later)], P, now, periodsLabel);
  assert.equal(dated.showsAt, "2027-01-11T08:00:00.000Z");
  assert.equal(dated.only, null);
  // One period open now: not "shows on".
  assert.equal(itemVisibility([row("p1"), row("p2", later), row("p3", later)], P, now, periodsLabel).showsAt, null);
});

test("the eye says the state in words, then what a click does", () => {
  const when = () => "Mon, Jan 12, 7:00 AM";
  assert.equal(eyeLabel({ hidden: true, only: null, showsAt: null }, when), "Hidden from students. Click to show.");
  assert.equal(eyeLabel({ hidden: false, only: null, showsAt: null }, when), "Shown to students. Click to hide.");
  assert.equal(eyeLabel({ hidden: false, only: "P2 · P3", showsAt: null }, when), "Shown to only P2 · P3. Click to hide.");
  assert.equal(eyeLabel({ hidden: false, only: null, showsAt: later }, when), "Shows Mon, Jan 12, 7:00 AM. Click to hide.");
  assert.equal(showButtonLabel(1), "Show to 1 period");
  assert.equal(showButtonLabel(3), "Show to 3 periods");
});

test("a unit: hidden, shows on a date (until it comes), shown", () => {
  assert.equal(unitVisibility({ hidden: true, showsAt: null }, now), "hidden");
  assert.equal(unitVisibility({ hidden: false, showsAt: later }, now), "scheduled");
  assert.equal(unitVisibility({ hidden: false, showsAt: past }, now), "shown");
  assert.equal(unitVisibility({}, now), "shown");
});
