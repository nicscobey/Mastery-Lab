import assert from "node:assert/strict";
import { test } from "node:test";
import { REGIONS } from "@/lib/labs/dissection/regions";
import { LABS } from "@/lib/labs/registry";
import { LESSONS } from "@/lib/lessons/catalog";
import { getLibraryItem, LIBRARY } from "@/lib/library/items";
import { CHECKS } from "@/lib/library/checks";
import { pickedFor, TESTS } from "@/lib/library/tests";
import { isExtra } from "@/lib/library/kinds";
import { LESSON_NOTES } from "@/lib/library/lesson-notes";
import { GROUPS, NOTES } from "@/lib/library/notes";
import { firstTicked, guessUnit, recommend, type LibraryClass } from "@/lib/library/place";
import { PRACTICE, practiceSize } from "@/lib/library/practice";
import { answersInPlace, readCheckContent, readPracticeContent } from "@/lib/library/practice-content";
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
  drafts: [],
  currentUnitId: "u2",
  has: [],
  ...more,
});
const item = (id: string) => getLibraryItem(id)!;

test("the library lists every lab and lesson there is to see, and nothing that's only planned", () => {
  const real = [...LESSONS, ...LABS.filter((l) => l.status === "available" || l.preview)].map((l) => l.id);
  assert.deepEqual(LIBRARY.filter((x) => !isExtra(x.kind)).map((x) => x.id).sort(), real.sort());
  assert.deepEqual(Object.keys(NOTES).sort(), real, "a note for each, and none left over");
  assert.ok(!getLibraryItem("boyles-law"));
  for (const x of LIBRARY) {
    assert.ok(GROUPS[x.subject]?.includes(x.group), `${x.id}'s group is listed`);
    assert.ok(x.goals.length > 0, `${x.id} says what students can do`);
    if (!isExtra(x.kind)) assert.equal(x.ready, [...LABS, ...LESSONS].find((l) => l.id === x.id)!.status === "available");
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

test("the dissection table is found by its muscles, and by biology", () => {
  assert.equal(ids("hamstrings")[0], "dissection-thigh");
  assert.equal(ids("calf")[0], "dissection-leg");
  assert.equal(ids("forearm")[0], "dissection-forearm");
  const bio = searchLibrary("biology", LIBRARY).found;
  assert.ok(bio.length >= 5 && bio.every((f) => f.item.subject === "biology"));
});

test("every muscle on the dissection table is found by its name", () => {
  for (const r of REGIONS) for (const m of r.muscles) assert.ok(ids(m.name).slice(0, 3).includes(`dissection-${r.id}`), m.name);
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
  const none = searchLibrary("titration test", LIBRARY);
  assert.deepEqual([none.kind, none.read], [null, []]);
  assert.match(none.notes[0], /no tests on that yet/);
  assert.equal(none.found[0].item.id, "titration");
  assert.match(searchLibrary("titration quiz", LIBRARY).notes[0], /no checks on that yet/);
});

test("nothing for it is nothing; most of the words is close", () => {
  assert.deepEqual(ids("photosynthesis"), []);
  assert.deepEqual(ids("physics"), []);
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

  assert.equal(recommend(cls({ subject: "physics", name: "Physics" }), LIBRARY), null);
  const muscles = recommend(cls({ subject: "biology", name: "Anatomy", units: [{ id: "u", title: "The Muscular System" }], currentUnitId: "u" }), LIBRARY)!;
  assert.ok(muscles.unit && muscles.items.every((x) => x.subject === "biology"));
  assert.equal(recommend(cls({ name: "AP Bio" }), LIBRARY), null, "its name says another subject");
  const has = ["titration", "unlabeled-jar", "lesson-mole-ratios", "lesson-balancing-equations", "notes-mole-ratios", "notes-balancing-equations", "practice-mole-ratios", "practice-balancing-equations", "check-mole-ratios", "check-balancing-equations", "test-mole-ratios", "test-balancing-equations"].map((itemId) => ({ itemId, activityId: itemId, unitId: null }));
  assert.equal(recommend(cls({ units: [], has }), LIBRARY), null);
});

// What a teacher would type for each, and one that has to be among the first three.
const TYPED: Record<string, string[]> = {
  "dissection-arm-bones": ["arm bones", "humerus", "scapula", "clavicle", "radius and ulna", "carpals", "bone markings", "skeletal system", "collarbone"],
  "dissection-trunk-bones": ["spine", "vertebrae", "rib cage", "sternum", "backbone", "atlas and axis", "sacrum", "floating ribs"],
  "dissection-skull-bones": ["skull", "cranium", "sutures", "mandible", "jaw", "facial bones", "foramen magnum", "sinuses", "cheekbone"],
  "dissection-leg-bones": ["leg bones", "femur", "tibia and fibula", "pelvis", "patella", "tarsals", "kneecap", "hip bone", "calcaneus"],
  "dissection-abs": ["abs", "abdominal muscles", "core muscles", "six pack", "obliques", "rectus abdominis"],
  "dissection-arm": ["biceps", "triceps", "upper arm", "elbow", "deltoid", "opposing muscles"],
  "dissection-forearm": ["forearm", "wrist", "grip", "brachioradialis"],
  "dissection-thigh": ["thigh", "hamstrings", "quads", "quadriceps", "knee"],
  "dissection-leg": ["calf", "shin", "achilles tendon", "ankle", "lower leg", "gastrocnemius"],
  density: ["density", "sig figs", "significant figures", "measurement", "measuring volume", "water displacement", "graduated cylinder", "mass and volume", "percent error", "accuracy and precision"],
  "atomic-structure": ["atoms", "isotopes", "ions", "atomic structure", "protons neutrons electrons", "valence electrons", "average atomic mass", "subatomic particles", "periodic table", "bohr model", "electron configuration", "atomic number"],
  "molecular-polarity": ["molecular geometry", "electron geometry", "lewis dots", "lewis structures", "polarity", "vsepr", "hydrogen bonding", "covalent bonds", "intermolecular forces", "london dispersion", "electronegativity", "molecule shapes", "bond angles", "polar or nonpolar"],
  "mole-conversions": ["molar mass", "how many grams", "grams to moles", "moles to grams", "avogadros number", "Avogadro's number", "mole conversions", "moles", "dimensional analysis", "molecular weight", "formula mass"],
  "balancing-equations": ["balancing equations", "balance chemical equations", "conservation of mass", "chemical reactions", "coefficients"],
  "lesson-balancing-equations": ["balancing equations", "balance chemical equations", "conservation of mass", "law of conservation of mass", "coefficients", "balencing equations"],
  "ionic-equations": ["solubility rules", "solubility", "precipitation", "precipitation reactions", "precipitates", "net ionic equations", "spectator ions", "double replacement", "soluble or insoluble", "solubility chart"],
  "activity-series": ["single replacement", "single displacement", "activity series", "reactivity series", "types of reactions", "predicting products"],
  redox: ["redox", "redox reactions", "oxidation", "oxidation numbers", "oxidation states", "half reactions", "leo ger", "electrochemistry", "oxidizing agent"],
  "lesson-mole-ratios": ["mole ratio", "mole ratios", "mole to mole", "intro to stoichiometry", "stoichiometry", "bca table", "ice table"],
  stoichiometry: ["limiting reactant", "limiting reagent", "percent yield", "theoretical yield", "excess reactant", "stoichiometry", "gram to gram", "mass to mass"],
  titration: ["titration", "acids and bases", "acid base", "molarity", "neutralization", "ph", "indicators", "phenolphthalein", "concentration", "buret", "equivalence point"],
  "unlabeled-jar": ["unknown substance", "identify an unknown", "mystery powder", "white powder", "investigation", "flame test", "conductivity", "qualitative analysis", "baking soda", "claim evidence reasoning"],
  "gas-laws": ["gass laws", "gas laws", "ideal gas law", "boyles law", "Boyle's law", "charles law", "pv=nrt", "kinetic molecular theory", "pressure and volume", "combined gas law", "pressure"],
};

test("the ordinary words for every lab and lesson find it", () => {
  assert.deepEqual(Object.keys(TYPED).sort(), LIBRARY.filter((x) => !isExtra(x.kind)).map((x) => x.id).sort(), "words for each");
  const missed = Object.entries(TYPED).flatMap(([id, typed]) => typed.filter((q) => !ids(q).slice(0, 3).includes(id) || searchLibrary(q, LIBRARY).loose).map((q) => `${q}: ${ids(q).join(", ") || "nothing"}, not ${id}`));
  assert.deepEqual(missed, []);
});

test("geometry is a shape beside molecules, and a subject by itself", () => {
  assert.equal(readQuery("molecular geometry").subject, null);
  assert.equal(readQuery("geometry").subject, "math");
  assert.deepEqual(ids("geometry"), []);
});

test("short, quick, half an hour and 1 hour are times, and how hard is left out", () => {
  for (const q of ["short lab", "quick lab", "half hour lab", "half an hour lab", "a half hour lab", "lab under half an hour", "lab 30 min"]) {
    assert.deepEqual([readQuery(q).within, readQuery(q).words, readQuery(q).read.length], [30, [], 2], q);
    assert.ok(ids(q).length > 0, q);
  }
  for (const q of ["1 hour", "an hour", "one hour", "hour long", "1 hr"]) assert.deepEqual([readQuery(q).within, readQuery(q).words], [60, []], q);
  assert.equal(readQuery("1.5 hours").within, 90);
  const none = searchLibrary("a short lesson on moles", LIBRARY);
  assert.equal(none.found[0].item.id, "lesson-mole-ratios");
  assert.match(none.notes[0], /takes 30 minutes or less/);
  assert.deepEqual(none.read, ["Lessons"]);
  assert.equal(ids("easy").length, LIBRARY.filter((x) => !isExtra(x.kind)).length);
  assert.match(readQuery("easy lab").notes[0], /don’t rate how hard/);
});

test("half the words is close enough to show, and says so", () => {
  const s = searchLibrary("titration volcano", LIBRARY);
  assert.ok(s.loose);
  assert.equal(s.found[0].item.id, "titration");
  assert.deepEqual(ids("kinetics"), [], "rates aren't kinetic theory");
});

test("one shared word isn't enough when the unit is about something else", () => {
  const about = (title: string) => recommend(cls({ units: [{ id: "u", title }], currentUnitId: "u" }), LIBRARY)!;
  for (const title of ["Kinetics", "Unit 9: Nuclear Reactions", "Reaction Rates", "Energy of Reactions", "Organic Reactions", "Quantum Theory", "Ionic Compounds", "Thermodynamics", "Chemical Equilibrium"]) assert.equal(about(title).unit, null, title);
  const first = (title: string) => about(title).items.map((x) => x.id);
  assert.ok(first("Chemical Reactions").includes("lesson-balancing-equations"));
  assert.ok(first("Reactions and Equations").includes("lesson-balancing-equations"));
  assert.deepEqual(first("Redox Reactions"), ["redox"]);
  assert.deepEqual(first("Kinetic Molecular Theory"), ["gas-laws"]);
  assert.deepEqual(first("Net Ionic Equations"), ["ionic-equations"]);
  assert.deepEqual(first("Gas Laws"), ["gas-laws"]);
  assert.ok(first("Acids and Bases").includes("titration"));
  assert.ok(first("Atomic Structure").includes("atomic-structure"));
  assert.ok(first("Chemical Composition").includes("mole-conversions"));
});

test("practice goes with its lesson, is about the same things, and each skill has the 10 questions practice needs", () => {
  for (const p of PRACTICE) {
    const x = item(p.id);
    const lesson = item(p.with);
    assert.equal(lesson.kind, "lesson");
    assert.deepEqual([x.kind, x.ready, x.goesWith, lesson.goesWith], ["practice", true, lesson.id, x.id]);
    assert.deepEqual([x.topics, x.group, x.subject], [lesson.topics, lesson.group, lesson.subject]);
    assert.equal(x.preview, null);
    assert.ok(p.skills.every((s) => s.questions >= 10), p.id);
  }
  assert.equal(practiceSize(item("practice-mole-ratios").skills), "4 skills, 58 questions");
});

test("a search shows practice only when it's asked for, and always counts it", () => {
  assert.ok(!ids("mole ratios").includes("practice-mole-ratios"));
  assert.deepEqual(searchLibrary("mole ratios", LIBRARY).extras.map((f) => f.item.id), ["notes-mole-ratios", "practice-mole-ratios", "check-mole-ratios", "test-mole-ratios"]);
  // The old name still finds each of them, and all five have the new one.
  for (const [q, id] of [["mole ratios quiz", "check-mole-ratios"], ["mole ratios test", "test-mole-ratios"], ["mole ratio notes", "notes-mole-ratios"]]) assert.deepEqual(ids(q), [id], q);
  for (const x of LIBRARY.filter((i) => i.id.endsWith("-mole-ratios"))) assert.match(x.name, /^(\w+: )?Introduction to Stoichiometry$/);
  assert.equal(ids("intro to stoichiometry")[0], "lesson-mole-ratios");
  assert.deepEqual(ids("introduction to stoichiometry notes"), ["notes-mole-ratios"]);
  for (const q of ["mole ratio practice", "stoichiometry worksheet", "bca table homework"]) assert.deepEqual(ids(q), ["practice-mole-ratios"], q);
  assert.deepEqual(readQuery("balancing practice").read, ["Practice"]);
  assert.deepEqual(ids("balancing practice"), ["practice-balancing-equations"]);
  assert.deepEqual(ids("practice").sort(), PRACTICE.map((p) => p.id).sort());
  assert.deepEqual(ids("titration practice"), ["titration"], "none on that: what else there is");
});

test("notes go with their lesson, and are found when notes, slides or a handout are asked for", () => {
  for (const n of LESSON_NOTES) {
    const [x, lesson] = [item(n.id), item(n.with)];
    assert.deepEqual([lesson.kind, x.kind, x.ready, x.goesWith, lesson.notes, x.slides], ["lesson", "notes", true, lesson.id, x.id, n.slides]);
    assert.deepEqual([x.topics, x.group, x.subject, x.preview, x.check], [lesson.topics, lesson.group, lesson.subject, null, null]);
  }
  assert.ok(!ids("mole ratios").includes("notes-mole-ratios"));
  for (const q of ["mole ratio notes", "mole ratios slides", "stoichiometry powerpoint", "handout on mole ratios", "mole ratio slideshow"]) assert.deepEqual(ids(q), ["notes-mole-ratios"], q);
  assert.deepEqual(readQuery("balancing notes").read, ["Notes"]);
  assert.match(searchLibrary("titration notes", LIBRARY).notes[0], /no notes on that yet/);
  const shown = (has: string[]) => recommend(cls({ units: [], has: has.map((itemId) => ({ itemId, activityId: "a", unitId: null })) }), LIBRARY)!.items.map((x) => x.id);
  assert.ok(shown(["lesson-mole-ratios"]).includes("notes-mole-ratios") && !shown(["lesson-mole-ratios"]).includes("notes-balancing-equations"));
});

test("a check goes with its lesson, and is found when a quiz is asked for", () => {
  for (const c of CHECKS) {
    const [x, lesson] = [item(c.id), item(c.with)];
    assert.deepEqual([lesson.kind, x.kind, x.ready, x.goesWith, lesson.check, x.questions], ["lesson", "check", true, lesson.id, x.id, 5]);
    assert.deepEqual([x.topics, x.group, x.subject, x.preview], [lesson.topics, lesson.group, lesson.subject, null]);
  }
  assert.ok(!ids("mole ratios").includes("check-mole-ratios"));
  for (const q of ["mole ratio quiz", "mole ratios quizzes", "mole ratio exit ticket", "exit slip on mole ratios", "formative assessment mole ratios", "mole ratio check"]) assert.deepEqual(ids(q), ["check-mole-ratios"], q);
  assert.deepEqual(readQuery("balancing exit tickets").read, ["Checks"]);
  assert.deepEqual(ids("quiz").sort(), CHECKS.map((c) => c.id).sort());
  const shown = recommend(cls({ units: [], has: [{ itemId: "lesson-mole-ratios", activityId: "a", unitId: null }, { itemId: "notes-mole-ratios", activityId: "b", unitId: null }] }), LIBRARY)!.items.map((x) => x.id);
  assert.ok(shown.includes("check-mole-ratios") && !shown.includes("check-balancing-equations"));
  assert.equal(readCheckContent(null), null);
  assert.equal(readCheckContent({ questions: [{ type: "choice", prompt: "a", choices: ["no", "yes"], correct: 2 }] })![0].choices[1].right, true);
});

test("a test goes with its lesson, asks about the same skills as its practice, and is found when a test is asked for", () => {
  for (const t of TESTS) {
    const [lesson, x] = [t.with, t.id].map((id) => LIBRARY.find((i) => i.id === id)!);
    assert.deepEqual([lesson.kind, x.kind, x.ready, x.goesWith, lesson.test, x.questions], ["lesson", "test", true, lesson.id, x.id, 10]);
    assert.deepEqual(t.skills.map((s) => s.title), PRACTICE.find((p) => p.with === t.with)!.skills.map((s) => s.title));
    // Two classes get different ones, and there's always one to swap for.
    for (const s of t.skills) assert.ok(s.of >= 2 * s.draw, s.title);
  }
  assert.ok(!ids("balancing").includes("test-balancing-equations"));
  for (const q of ["balancing test", "balancing exam", "unit test on balancing equations", "tests about balancing"]) assert.deepEqual(ids(q), ["test-balancing-equations"], q);
  const { read, words } = searchLibrary("balancing test", LIBRARY);
  assert.deepEqual([read, words], [["Tests"], ["balancing"]]);
});

test("a question's key says which test and skill it was picked for", () => {
  assert.deepEqual(pickedFor("test-mole-ratios/2/q7"), { testId: "test-mole-ratios", skill: 2 });
  for (const none of [null, undefined, "", "test-mole-ratios"]) assert.equal(pickedFor(none), null);
});

test("practice is recommended by itself only to a class that has its lesson without it", () => {
  const shown = (has: string[]) => recommend(cls({ units: [], has: has.map((itemId) => ({ itemId, activityId: itemId, unitId: null })) }), LIBRARY)?.items.map((x) => x.id) ?? [];
  assert.ok(!shown([]).some((id) => id.startsWith("practice-")));
  assert.ok(shown(["lesson-mole-ratios"]).includes("practice-mole-ratios"));
  assert.ok(!shown(["lesson-mole-ratios", "practice-mole-ratios"]).includes("practice-mole-ratios"));
});

test("a practice's questions are read with what's right in them", () => {
  assert.equal(readPracticeContent(null), null);
  const [skill] = readPracticeContent({
    title: "x",
    skills: [{ title: "One", questions: [
      { type: "choice", prompt: "a", choices: ["no", "yes"], correct: 2, note: "n" },
      { type: "number", prompt: "b", number: { answers: [{ kind: "exact", written: "4.0" }] } },
      { type: "blanks", prompt: "[blank 1]", prompt_html: '<p><span data-blank="1"></span> Na</p>', blanks: [{ kind: "typed", answers: ["4"] }] },
    ] }],
  })!;
  assert.deepEqual(skill.questions.map((q) => [q.choices.find((c) => c.right)?.text, q.number, q.blanks, q.note]), [["yes", null, [], "n"], [undefined, "4.0", [], null], [undefined, null, ["4"], null]]);
  assert.equal(answersInPlace(skill.questions[2].html!, skill.questions[2].blanks), "<p><u>4</u> Na</p>");
});
