// The reference-panel full-screen exception (docs/practice-integrity-design.md §4.5).
// Run with the lab tests' loader:
//   node --import ./lib/labs/titration/test/register.mjs --test "lib/test/*.test.ts"
import test from "node:test";
import assert from "node:assert/strict";
import { REFERENCE_GRACE_MS, createFullscreenGrace, type GraceVoidCause } from "../fullscreen-grace";

function setup() {
  let clock = 0;
  let pending: { fn: () => void; at: number } | null = null;
  const log: string[] = [];
  const voids: GraceVoidCause[] = [];
  const excused: number[] = [];
  const grace = createFullscreenGrace({
    onStart: () => log.push("start"),
    onExcused: (ms) => excused.push(ms),
    onVoid: (cause) => voids.push(cause),
    now: () => clock,
    setTimer: (fn, ms) => (pending = { fn, at: clock + ms }),
    clearTimer: () => (pending = null),
  });
  const advance = (ms: number) => {
    clock += ms;
    if (pending && clock >= pending.at) {
      const { fn } = pending;
      pending = null;
      fn();
    }
  };
  return { grace, advance, log, voids, excused, timerPending: () => pending !== null };
}

test("the grace period is 5 seconds", () => {
  assert.equal(REFERENCE_GRACE_MS, 5000);
});

test("panel closed: leaving full screen gets no grace (the page voids as usual)", () => {
  const t = setup();
  assert.equal(t.grace.exit(false), false);
  assert.equal(t.grace.active, false);
  assert.deepEqual(t.log, []);
  assert.equal(t.timerPending(), false);
});

test("panel open, back within 5 seconds with nothing else: excused, not voided", () => {
  const t = setup();
  assert.equal(t.grace.exit(true), true);
  assert.deepEqual(t.log, ["start"]);
  t.advance(3200);
  assert.equal(t.grace.returned(), true);
  assert.deepEqual(t.excused, [3200]);
  assert.deepEqual(t.voids, []);
  assert.equal(t.timerPending(), false);
  t.advance(10_000);
  assert.deepEqual(t.voids, [], "no late void after an excused return");
});

test("back just before 5 seconds: excused", () => {
  const t = setup();
  t.grace.exit(true);
  t.advance(4999);
  t.grace.returned();
  assert.deepEqual(t.excused, [4999]);
  assert.deepEqual(t.voids, []);
});

test("not back within 5 seconds: voided at 5 seconds; a later return is an ordinary return", () => {
  const t = setup();
  t.grace.exit(true);
  t.advance(4999);
  assert.deepEqual(t.voids, []);
  t.advance(1);
  assert.deepEqual(t.voids, ["timeout"]);
  assert.equal(t.grace.active, false);
  assert.equal(t.grace.returned(), false, "the page handles it as a normal return");
  assert.deepEqual(t.excused, []);
});

for (const cause of ["tab_hidden", "window_blur", "page_left"] as const) {
  test(`${cause} during the grace period: voided at once, even if back in time`, () => {
    const t = setup();
    t.grace.exit(true);
    t.advance(1000);
    assert.equal(t.grace.disturbed(cause), true);
    assert.deepEqual(t.voids, [cause]);
    assert.equal(t.timerPending(), false);
    assert.equal(t.grace.returned(), false);
    t.advance(10_000);
    assert.deepEqual(t.voids, [cause], "voided once");
    assert.deepEqual(t.excused, []);
  });
}

test("outside a grace period, blur and returns are left to the page", () => {
  const t = setup();
  assert.equal(t.grace.disturbed("window_blur"), false);
  assert.equal(t.grace.returned(), false);
  assert.deepEqual(t.voids, []);
});

test("each exit gets its own grace period", () => {
  const t = setup();
  t.grace.exit(true);
  t.advance(2000);
  t.grace.returned();
  t.grace.exit(true);
  t.advance(4000);
  t.grace.returned();
  assert.deepEqual(t.excused, [2000, 4000]);
  t.grace.exit(true);
  t.advance(5000);
  assert.deepEqual(t.voids, ["timeout"]);
});

test("dispose drops a grace period without voiding or excusing", () => {
  const t = setup();
  t.grace.exit(true);
  t.grace.dispose();
  t.advance(10_000);
  assert.deepEqual(t.voids, []);
  assert.deepEqual(t.excused, []);
  assert.equal(t.grace.active, false);
});
