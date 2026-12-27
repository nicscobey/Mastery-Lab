import assert from "node:assert/strict";
import { test } from "node:test";
import { LABS } from "@/lib/labs/registry";
import { LESSONS } from "@/lib/lessons/catalog";
import { getLibraryItem, LIBRARY } from "@/lib/library/items";
import { GROUPS, NOTES } from "@/lib/library/notes";
import { firstTicked, guessUnit, recommend, type LibraryClass } from "@/lib/library/place";
import { readQuery, searchLibrary } from "@/lib/library/search";

const ids = (q: string) => searchLibrary(q, LIBRARY).found.map((f) => f.item.id);
const cls = (more: Partial<LibraryClass> = {}): LibraryClass => ({
  id: "c1",
  name: "Chemistry",
  subject: "chemistry",
  units: [
    { id: "u1", title: "Unit 1: Atoms" },
    { id: "u2", title: "Unit 2: Moles" },
    { id: "u3", title: "Unit 3: Gases" },
  ],
  currentUnitId: "u2",
  has: [],
  ...more,
});
const item = (id: string) => getLibraryItem(id)!;

test("the library lists every lab and lesson there is to see, and nothing that's only planned", () => {
  const real = [...LESSONS, ...LABS.filter((l) => l.status === "available" || l.preview)].map((l) => l.id);
  assert.deepEqual([...LIBRARY.map((x) => x.id)].sort(), real.sort());
  assert.deepEqual(Object.keys(NOTES).sort(), real, "a note for each, and none left over");
  assert.ok(!getLibraryItem("boyles-law"));
  for (const x of LIBRARY) {
    assert.ok(GROUPS[x.subject]?.includes(x.group), `${x.id}'s group is listed`);
    assert.ok(x.goals.length > 0, `${x.id} says what students can do`);
    assert.equal(x.ready, [...LABS, ...LESSONS].find((l) => l.id === x.id)!.status === "available");
  }
});

test("nothing in it says master, or assignment", () => {
  assert.doesNotMatch(JSON.stringify(LIBRARY), /master|assignment/i);
});

test("plain words find things, best first", () => {
  assert.equal(ids("mole ratios")[0], "lesson-mole-ratios");
  assert.equal(ids("titration")[0], "titration");
  assert.equal(ids("gas laws")[0], "gas-laws");
  assert.deepEqual(ids("balancing").slice(0, 2), ["lesson-balancing-equations", "balancing-equations"]);
  assert.equal(ids("balancing lab")[0], "balancing-equations");
});

test("a slip in spelling, half a word, and words teachers use", () => {
  assert.equal(ids("titation")[0], "titration");
  assert.ok(ids("stoich").includes("lesson-mole-ratios"));
  assert.ok(ids("stoich").includes("stoichiometry"));
  assert.deepEqual(ids("vsepr"), ["molecular-polarity"]);
  assert.equal(ids("imfs")[0], "molecular-polarity");
  assert.equal(ids("oil rig")[0], "redox");
  assert.ok(!ids("mass").includes("gas-laws"), "a word we know isn't taken for one like it");
  assert.deepEqual(ids("balance").slice(0, 2), ids("balancing").slice(0, 2));
  assert.equal(ids("gases")[0], "gas-laws");
});

test("a student's mistake finds what works on it, and says so", () => {
  const { found } = searchLibrary("students change the subscript", LIBRARY);
  assert.ok(found.slice(0, 3).some((f) => f.item.id === "lesson-balancing-equations"));
  assert.ok(found.some((f) => f.why?.startsWith("Works on the mistake:")));
  assert.equal(searchLibrary("titration", LIBRARY).found[0].why, null, "its name says it already");
});

test("minutes, kinds, subjects and standards are read out of the words", () => {
  const q = readQuery("chem lab under 30 min about gases");
  assert.deepEqual([q.kind, q.subject, q.within, q.words], ["lab", "chemistry", 30, ["gas"]]);
  assert.deepEqual(q.read, ["30 minutes or less", "Chemistry", "Labs"]);
  assert.ok(searchLibrary("lab 30 minutes", LIBRARY).found.every((f) => f.item.kind === "lab" && f.item.minutes <= 30));
  assert.ok(ids("HS-PS1-7").includes("titration"));
  assert.ok(!ids("HS-PS1-7").includes("gas-laws"));
  assert.deepEqual(ids("AP Chemistry 4.8"), ["titration"]);
});

test("what's left out is said: unit numbers, grades, and kinds it doesn't have", () => {
  assert.match(readQuery("unit 6 redox").notes[0], /numbers its units differently/);
  assert.deepEqual(readQuery("unit 6 redox").words, ["redox"]);
  assert.match(readQuery("10th grade atoms").notes[0], /high school for now/);
  assert.match(readQuery("stoichiometry quiz").notes[0], /lessons and labs so far/);
  assert.ok(ids("stoichiometry quiz").length > 0);
});

test("nothing for it is nothing; most of the words is close", () => {
  assert.deepEqual(ids("photosynthesis"), []);
  assert.deepEqual(ids("biology"), []);
  const close = searchLibrary("titration burette volcano", LIBRARY);
  assert.ok(close.loose);
  assert.equal(close.found[0].item.id, "titration");
});

test("the unit whose name fits, else the one being taught, else no unit", () => {
  assert.deepEqual(guessUnit(cls(), item("gas-laws")), { unitId: "u3", why: "Picked because the unit’s name fits." });
  assert.deepEqual(guessUnit(cls(), item("lesson-mole-ratios")), { unitId: "u2", why: "You’re teaching this unit now, and its name fits." });
  assert.equal(guessUnit(cls(), item("titration")).unitId, "u2");
  assert.match(guessUnit(cls(), item("titration")).why, /teaching now/);
  assert.equal(guessUnit(cls({ currentUnitId: null }), item("titration")).unitId, null);
  assert.match(guessUnit(cls({ units: [], currentUnitId: null }), item("titration")).why, /no units yet/);
  assert.equal(guessUnit(cls({ subject: "biology" }), item("gas-laws")).unitId, "u2", "another subject's unit names aren't compared");
});

test("a class starts ticked only when it's clear which", () => {
  const bio = cls({ id: "b", subject: "biology" });
  const x = item("titration");
  assert.deepEqual(firstTicked([cls()], x), ["c1"]);
  assert.deepEqual(firstTicked([cls(), bio], x), ["c1"]);
  assert.deepEqual(firstTicked([cls(), cls({ id: "c2" })], x), []);
  assert.deepEqual(firstTicked([cls({ has: [{ itemId: "titration", activityId: "a", unitId: null }] })], x), [], "it's there already");
});

test("recommended: about the unit being taught, else what's ready, else nothing", () => {
  const moles = recommend(cls(), LIBRARY)!;
  assert.equal(moles.unit, "Unit 2: Moles");
  assert.ok(moles.items.some((x) => x.id === "lesson-mole-ratios"));
  assert.ok(moles.items.length <= 4);
  const after = moles.items.findIndex((x) => !x.ready);
  assert.ok(after < 0 || moles.items.slice(after).every((x) => !x.ready), "what can be added comes first");

  const vague = recommend(cls({ units: [{ id: "u", title: "Unit 4" }], currentUnitId: "u" }), LIBRARY)!;
  assert.equal(vague.unit, null);
  assert.ok(vague.items.every((x) => x.ready));

  assert.equal(recommend(cls({ subject: "biology", name: "Biology" }), LIBRARY), null);
  assert.equal(recommend(cls({ name: "AP Bio" }), LIBRARY), null, "its name says another subject");
  const has = ["titration", "lesson-mole-ratios", "lesson-balancing-equations"].map((itemId) => ({ itemId, activityId: itemId, unitId: null }));
  assert.equal(recommend(cls({ units: [], has }), LIBRARY), null);
});
