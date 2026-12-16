import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { LABS, getLab, labRunHref, matchesSearch, unitsOf, visibleLabs } from "../../registry";
import { LAB_ID } from "../constants";

test("registry: ids are unique and valid lab_attempts.lab_id values", () => {
  const ids = LABS.map((l) => l.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z][a-z0-9-]{1,40}$/);
  assert.equal(getLab(LAB_ID)?.status, "available", "the titration lab is listed under its engine's id");
});

test("registry: students see available labs only; teachers see coming soon too", () => {
  assert.ok(visibleLabs(false).every((l) => l.status === "available"));
  assert.equal(visibleLabs(true).length, LABS.length);
  // The density lab: Coming soon, with a teacher's Preview.
  assert.equal(getLab("density")?.status, "coming_soon");
  assert.equal(getLab("density")?.preview, true);
  assert.ok(!visibleLabs(false).some((l) => l.id === "density"));
});

test("registry: the database opens exactly the labs that are available here", () => {
  // private.lab_is_available decides who can start an attempt or add a lab to
  // a unit, whatever the page shows. Opening a lab takes both: its status
  // here, and a migration that replaces that function.
  const dir = path.join(process.cwd(), "supabase", "migrations");
  const bodies = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .flatMap((f) => [...readFileSync(path.join(dir, f), "utf8").matchAll(/create (?:or replace )?function private\.lab_is_available\(p_lab_id text\)[\s\S]*?as \$\$([\s\S]*?)\$\$/g)].map((m) => m[1]));
  const open = [...(bodies.at(-1) ?? "").matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(open.sort(), LABS.filter((l) => l.status === "available").map((l) => l.id).sort());
});

test("registry: an available lab has what its page needs", () => {
  for (const lab of LABS.filter((l) => l.status === "available")) {
    assert.ok(lab.story && lab.steps.length >= 3 && lab.modes.length > 0, lab.id);
  }
});

test("registry: search matches every word in name, unit, keywords or standards", () => {
  const lab = getLab("titration")!;
  assert.ok(matchesSearch(lab, "acid burette"));
  assert.ok(matchesSearch(lab, "HS-PS1-7"));
  assert.ok(matchesSearch(lab, ""));
  assert.ok(!matchesSearch(lab, "acid syringe"));
  assert.deepEqual(unitsOf(LABS), ["Acids & bases", "Matter & measurement", "Gases", "Energy"]);
});

test("registry: the lab's own route, in a mode", () => {
  assert.equal(labRunHref("titration", "guided"), "/labs/titration/lab?mode=guided");
  assert.equal(labRunHref("titration", "free_play", { startNew: true }), "/labs/titration/lab?mode=free&new=1");
  assert.equal(labRunHref("titration", "guided", { preview: true }), "/labs/titration/lab?mode=guided&preview=1");
});
