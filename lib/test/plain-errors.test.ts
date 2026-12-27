// Every error a teacher or student can see says what to do, in plain words.
// Reads every message the migrations can raise, so a new one can't reach the
// screen in the database's own words.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { NOT_ALLOWED, RELOAD, SIGNED_OUT, TRY_AGAIN, explain, saveError } from "../db-errors";

const root = path.join(import.meta.dirname, "../..");
const say = (m: string, code = "22023") => explain({ code, message: `mastery_lab: ${m}` });

const messages = new Set<string>();
const dir = path.join(root, "supabase/migrations");
for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
  for (const m of readFileSync(path.join(dir, f), "utf8").matchAll(/'mastery_lab: ((?:[^']|'')+)'/g)) messages.add(m[1].replaceAll("''", "'").replaceAll("%%", "%"));
}

test("no database message reaches the screen in a developer's words", () => {
  assert.ok(messages.size > 250, `found ${messages.size}`);
  const bad = [...messages]
    .filter((m) => m !== "this result is not flagged for review") // "for review": the everyday word
    .map((m) => [m, say(m.replace(/%(?! )/g, "X"))] as const)
    .filter(([, text]) => /objective|\bassignments?\b|\breviews?\b|master|formative|enroll|invariant|snapshot|immutable|\bnull\b|\binvalid\b|\bunknown\b|_|\(\)|mastery_lab|\bthis test\b|went wrong|[^.]$/i.test(text));
  assert.deepEqual(bad, []);
});

test("what someone can put right is said, not hidden behind 'reload'", () => {
  assert.equal(say("a weight is 0 to 100"), "A weight is 0 to 100.");
  assert.equal(say("review is archived"), "This practice is archived. Unarchive it first.");
  assert.equal(say("this test hasn't opened yet"), "This assessment hasn't opened yet.");
  assert.equal(say("your teacher has paused this test"), "Your teacher has paused this assessment.");
  assert.equal(say("the test student can look, but not join a team"), "The Test student can look, but not join a team.");
  assert.equal(say("practice is not available for this assignment", "55000"), "This practice isn't open right now.");
  assert.equal(say("the assessment has opened, so its close time can only move later"), "The assessment has opened, so its close time can only move later.");
  assert.equal(say("that doesn't look like a Calendar ID or a calendar link"), "That doesn't look like a Calendar ID or a calendar link.");
  assert.equal(say("a teacher cannot enroll in their own class"), "You teach this class, so you can't join it as a student.");
});

test("what the page sent doesn't fit: reload", () => {
  for (const m of ["invalid settings", "unknown setting colour", "objective ids must be non-null and distinct", "period not found"]) assert.equal(say(m), RELOAD);
});

test("signed out, not theirs, busy, and no connection each say what to do", () => {
  assert.equal(say("authentication required", "42501"), SIGNED_OUT);
  assert.equal(explain({ code: "PGRST303", message: "JWT expired" }), SIGNED_OUT);
  assert.equal(explain({ code: "42501", message: "permission denied for table x" }), NOT_ALLOWED);
  assert.match(explain({ code: "57014", message: "canceling statement due to statement timeout" }), /^STEMwise is busy/);
  assert.equal(explain({ message: "TypeError: fetch failed" }), TRY_AGAIN);
  assert.equal(explain({ code: "XX000", message: "relation objectives is broken" }), TRY_AGAIN);
});

test("pages that save as you type: only a lost connection or a busy moment is worth retrying", () => {
  assert.deepEqual(saveError({ code: "22023", message: "mastery_lab: a weight is 0 to 100" }), { error: "A weight is 0 to 100.", retry: false });
  assert.equal(saveError({ code: "", message: "TypeError: fetch failed" }).retry, true);
  assert.equal(saveError({ code: "57014", message: "canceling statement due to statement timeout" }).retry, true);
  assert.equal(saveError({ code: "42501", message: "x" }).retry, false);
});

test("no screen says 'Something went wrong' or 'Invalid request'", () => {
  const found: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) && /[sS]omething went wrong|Invalid request/.test(readFileSync(p, "utf8"))) found.push(p);
    }
  };
  walk(path.join(root, "app"));
  walk(path.join(root, "lib"));
  assert.deepEqual(found, []);
});
