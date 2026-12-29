import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { currentTask, resolve } from "../../core/guide";
import { createGuideStore } from "../../../../app/ui/labs/shell/guide/guide-store";
import { dissectionBriefing, dissectionGuide, OPENING } from "../guide";
import { DISSECTIONS, isDissection, labIdOf, regionIdOf } from "../labs";
import { boneOf, bonesIn, LIST_NAMES, listSays, partsIn, partsOf, type BoneList, type ListName } from "../bones";
import { near } from "../names";
import { dissectionScoreFor, storedDissectionScore } from "../pending-score";
import { actionsOf, answerInWords, askedInWords, boneThing, drawPractical, gaveInWords, jobsFor, isRight, STATIONS, stationsIn } from "../practical";
import { dissectionProgress } from "../progress";
import { BODIES, REGIONS, regionOn, REGIONS_OF } from "../regions";
import { stepsOf, type Region } from "../region";
import { sideOf, SIDES } from "../sides";
import { parseResumeState } from "../resume";
import { parseSavedDissection, recordOf } from "../saved";
import { practiceOf, scoreAttempt, scoringVersionOf, type DissectionRecord } from "../scoring";

// The dissection table: each region's facts fit together, the practical is
// fair and the same every time for an attempt, the score is what the design
// says (docs/labs/dissection-lab.md), and a saved attempt is checked.

const ID = "00000000-0000-4000-8000-000000000001";
const seeds = Array.from({ length: 200 }, (_, i) => `seed-${i}`);
const perfect = (r: Region, attemptId = ID): DissectionRecord => ({
  attemptId,
  rows: stepsOf(r).map((l) => ({ layer: l.id, opened: true, gave: l.check ? [l.check.choices[0]] : [] })),
  answers: Object.fromEntries(drawPractical(r, attemptId).map((s) => {
    if (r.set) return [s.id, s.skill === "job" ? s.muscle : boneThing(r, s.muscle).name];
    const m = r.muscles.find((x) => x.id === s.muscle)!;
    return [s.id, s.skill === "name" ? m.name : s.skill === "action" ? m.id : m[s.skill === "origin" ? "origin" : "insertion"][0]];
  })),
  events: [],
});
const saved = (r: Region, extra: Record<string, unknown> = {}) => ({
  attempt_id: ID, student_id: "s", lab_id: labIdOf(r.id), mode: "guided", status: "in_progress", started_at: "2026-12-28T10:00:00Z",
  revision: 0, last_event_seq: 0, events: [], trials: [], answers: {}, resume_state: {}, sim: null, unknown: null, score: null, ...extra,
});

test("every region has a lab, and every lab a region on both bodies", () => {
  assert.deepEqual(DISSECTIONS.map((l) => regionIdOf(l.id)).sort(), REGIONS.map((r) => r.id).sort());
  for (const r of REGIONS) for (const sex of ["male", "female"] as const) {
    assert.equal(regionOn(sex, r.id, null).id, r.id);
    for (const file of [regionOn(sex, r.id, null).file, BODIES[sex].file]) assert.ok(existsSync(path.join(process.cwd(), "public/labs/dissection", `${file}.bin`)), file);
    assert.deepEqual(REGIONS_OF[sex].map((x) => x.id), REGIONS.map((x) => x.id));
  }
  assert.equal(isDissection("dissection-heart"), false);
});

test("a region's facts fit together: ids, places, choices", () => {
  for (const r of REGIONS) {
    const places = r.places.map((p) => p.id), muscles = r.muscles.map((m) => m.id);
    assert.equal(new Set(places).size, places.length);
    // Each job is one choice, however many muscles do it, and each muscle's job is there to choose.
    assert.equal(new Set(actionsOf(r).map((m) => m.action)).size, actionsOf(r).length);
    for (const m of r.muscles) {
      const s = { id: `action:${m.id}`, skill: "action" as const, muscle: m.id };
      assert.equal(actionsOf(r).filter((x) => isRight(r, s, x.id)).length, 1, `${m.name}: one right choice`);
    }
    assert.equal(new Set(r.places.map((p) => p.name)).size, places.length, `${r.id}: two places with one name`);
    for (const m of r.muscles) {
      assert.ok(m.origin.length && m.insertion.length, m.name);
      for (const id of [...m.origin, ...m.insertion]) assert.ok(places.includes(id), `${m.name}: ${id}`);
      assert.ok(r.layers.some((l) => l.muscle === m.id), `${m.name} has a layer`);
    }
    for (const l of r.layers) if (l.muscle) assert.ok(muscles.includes(l.muscle), l.id);
    assert.ok(stepsOf(r).some((l) => l.check), `${r.id} has a quick check`);
    const text = JSON.stringify(r);
    assert.doesNotMatch(text, /master/i);
    assert.doesNotMatch(text, /this demo|female (muscle|part)s? (is|are|was|were)|adapted/i);
  }
});

test("the practical: 10 different questions, the same for an attempt, every muscle asked about", () => {
  for (const r of REGIONS) {
    for (const seed of seeds) {
      const p = drawPractical(r, seed);
      assert.equal(p.length, STATIONS);
      assert.equal(new Set(p.map((s) => s.id)).size, STATIONS);
      assert.deepEqual(p, drawPractical(r, seed));
      assert.equal(new Set(p.map((s) => s.muscle)).size, r.set ? STATIONS : Math.min(r.muscles.length, STATIONS));
      for (const s of p) assert.ok(answerInWords(r, s));
    }
    assert.ok(new Set(seeds.map((x) => JSON.stringify(drawPractical(r, x)))).size > 20, "attempts differ");
  }
});

test("answers: a small slip in spelling counts, another muscle's name never does", () => {
  const r = REGIONS.find((x) => x.id === "arm")!, name = { id: "name:biceps", skill: "name" as const, muscle: "biceps" };
  for (const yes of ["Biceps brachii", "biceps", "the bicep", "bicepts brachi"]) assert.equal(isRight(r, name, yes), true, yes);
  for (const no of ["triceps", "brachialis", "", "muscle", undefined]) assert.equal(isRight(r, name, no), false, String(no));
  // "muscle" at the end is no mistake, for any muscle; by itself it's no answer.
  for (const x of REGIONS) for (const m of x.muscles) assert.equal(near(`${m.name} muscle`, [m.name, ...m.also], []), "right", m.name);
  // A letter or two is only an answer if it's a short form, letter for letter.
  for (const x of REGIONS) for (const m of x.muscles) for (const few of ["e", "d", "as", "ta", "a", "ab", "xx"]) if (!m.also.some((a) => a.toLowerCase() === few)) assert.equal(near(few, [m.name, ...m.also], []), "wrong", `${few} / ${m.name}`);
  assert.equal(near("ED", ["Extensor digitorum", "ED"], []), "right");
  // Words that mean something else, often the opposite, are never slips of each other.
  for (const [no, name] of [["abductor longus", "Adductor longus"], ["abducter longus", "Adductor longus"], ["external oblique", "Internal oblique"], ["triceps femoris", "Biceps femoris"], ["vastus lateral", "Vastus medialis"], ["flexor carpi ulnar", "Flexor carpi radialis"], ["extensor carpi ulnar", "Flexor carpi ulnaris"], ["abdcutor longus", "Adductor longus"], ["tarsals", "Carpals"], ["tarsal", "Carpals"], ["metatarsals", "Metacarpals"], ["coronoid process", "Coracoid process"]]) assert.equal(near(no, [name], []), "wrong", no);
  for (const [yes, name] of [["aductor longus", "Adductor longus"], ["adducter longus", "Adductor longus"], ["bicep femoris", "Biceps femoris"], ["vastus medial", "Vastus medialis"], ["vastus lateral", "Vastus lateralis"], ["flexor carpi radial", "Flexor carpi radialis"], ["flexor carpi ulnar", "Flexor carpi ulnaris"], ["extensor carpi ulnar", "Extensor carpi ulnaris"], ["solues", "Soleus"], ["bicpes", "Biceps"], ["soleus muslce", "Soleus"], ["carpels", "Carpals"], ["corocoid process", "Coracoid process"], ["extenser digitorum", "Extensor digitorum"], ["rectusfemoris", "Rectus femoris"]]) assert.notEqual(near(yes, [name], []), "wrong", yes);
  // No muscle's own name is taken for another's.
  for (const x of REGIONS) for (const a of x.muscles) for (const b of x.muscles) if (a !== b) assert.equal(near(a.name, [b.name, ...b.also], [a.name, ...a.also]), "wrong", `${a.name} / ${b.name}`);
  const origin = { id: "origin:biceps", skill: "origin" as const, muscle: "biceps" };
  assert.equal(isRight(r, origin, "at coracoid"), true);
  assert.equal(isRight(r, origin, "at above socket"), true, "either head counts");
  assert.equal(isRight(r, origin, "at radius"), false);
  // Two muscles with the same job, word for word: either is right.
  const thigh = REGIONS.find((x) => x.id === "thigh")!, action = { id: "action:sm", skill: "action" as const, muscle: "sm" };
  for (const yes of ["sm", "st"]) assert.equal(isRight(thigh, action, yes), true, yes);
  for (const no of ["bf", "nothing", "", undefined]) assert.equal(isRight(thigh, action, no), false, String(no));
});

test("the score: 100 for everything right, 0 for nothing, and the areas add up", () => {
  for (const r of REGIONS) {
    assert.equal(scoreAttempt(perfect(r), r).total, 100, r.id);
    const none = scoreAttempt({ attemptId: ID, rows: [], answers: {}, events: [] }, r);
    assert.equal(none.total, 0, r.id);
    for (const a of none.areas) assert.ok(a.points === 0 && a.lost.every((l) => l.why && l.points > 0), a.name);
    const p = perfect(r), first = Object.keys(p.answers)[0];
    assert.equal(scoreAttempt({ ...p, answers: { ...p.answers, [first]: "xyzzy" } }, r).total, 94, "a question is worth 6");
    const check = stepsOf(r).find((l) => l.check)!, n = stepsOf(r).filter((l) => l.check).length;
    const second = p.rows.map((x) => (x.layer === check.id ? { ...x, gave: [check.check!.choices[1], check.check!.choices[0]] } : x));
    assert.ok(Math.abs(scoreAttempt({ ...p, rows: second }, r).total - (100 - 20 / n / 2)) < 0.11, "half on the second try");
    // A third try, however it got there, isn't worth anything.
    const third = p.rows.map((x) => (x.layer === check.id ? { ...x, gave: [check.check!.choices[1], check.check!.choices[2], check.check!.choices[0]] } : x));
    assert.ok(Math.abs(scoreAttempt({ ...p, rows: third }, r).total - (100 - 20 / n)) < 0.11);
  }
});

const BONES = REGIONS.find((r) => r.id === "arm-bones")!, SETS = REGIONS.filter((r) => r.set);
const LISTS = LIST_NAMES.map((list) => ({ list, add: [], drop: [] }) as BoneList);
const counts = (l: BoneList | null) => SETS.map((r) => { const x = regionOn("male", r.id, l); return [bonesIn(x).length, partsIn(x).length]; });
test("the three lists: how many names each has, and each has all of the one before", () => {
  assert.deepEqual(SETS.map((r) => r.id), ["arm-bones", "leg-bones", "trunk-bones", "skull-bones"]);
  const total = (l: BoneList) => counts(l).reduce((a, b) => [a[0] + b[0], a[1] + b[1]]);
  // The class's plan: 30 bones and 22 parts, 45 and 56, 56 and 81. In Extended the three cuneiforms are named instead of their group.
  assert.deepEqual(LISTS.map(total), [[30, 22], [45, 56], [55, 81]]);
  const ids = LISTS.map((l) => SETS.flatMap((r) => { const x = regionOn("male", r.id, l); return [...x.set!, ...partsOf(x)].map((y) => y.id); }));
  assert.deepEqual(ids[0].filter((x) => !ids[1].includes(x)), []);
  assert.deepEqual(ids[1].filter((x) => !ids[2].includes(x)), ["tarsals cuneiforms"]);
});

test("a set of bones: each has its own name and job", () => {
  // The first version, as its attempts have it.
  assert.deepEqual(SETS.map((r) => { const x = regionOn("male", r.id, null); return [x.set!.length, partsOf(x).length]; }), [[8, 15], [8, 18], [7, 14], [10, 13]]);
  for (const r of SETS) {
    const set = r.set!, parts = partsOf(r);
    for (const what of [parts.map((p) => p.job), [...set, ...parts].map((x) => x.name), [...set, ...parts].map((x) => x.id)]) assert.equal(new Set(what).size, what.length);
    for (const p of parts) { assert.doesNotMatch(p.job, /\.$/, "the card puts the period"); assert.ok(p.id.startsWith(`${boneOf(r, p.id)!.id} `)); }
    const names = new Set([...SETS.flatMap((x) => [...x.set!, ...partsOf(x)]).map((x) => x.id)]);
    for (const b of set) for (const c of [b.check, b.easier]) if (c) { assert.equal(new Set(c.choices).size, 3); for (const id of c.uses ?? []) assert.ok(names.has(id), id); }
  }
});

test("a list: nothing outside it is learned, asked, or offered as an answer", () => {
  const every = SETS.flatMap((r) => [...r.set!, ...partsOf(r)]);
  for (const list of LISTS) {
    const on = new Set(SETS.flatMap((r) => { const x = regionOn("male", r.id, list); return [...x.set!, ...partsOf(x)].map((y) => y.id); }));
    for (const { id } of SETS) for (const sex of ["male", "female"] as const) {
      const r = regionOn(sex, id, list), n = stationsIn(r);
      assert.equal(r, regionOn(sex, id, { ...list }), "the same one each time");
      assert.deepEqual(r.places.map((p) => p.id), partsOf(r).map((p) => p.id));
      assert.ok(stepsOf(r).some((x) => x.check), `${id}, ${list.list}: a quick check`);
      for (const b of r.set!) for (const u of b.check?.uses ?? []) if (r.set!.some((x) => x.id === u.split(" ")[0])) assert.ok(on.has(u), `${b.id} asks about ${u}`);
      assert.equal(n, Math.min(10, bonesIn(r).length + partsIn(r).length));
      for (const [i, seed] of seeds.slice(0, 60).entries()) {
        const p = drawPractical(r, seed);
        assert.equal(p.length, n);
        assert.equal(new Set(p.map((s) => s.muscle)).size, n, "nothing is asked about twice");
        for (const s of p) {
          assert.ok(on.has(s.muscle), s.muscle);
          if (i < 3) assert.ok(isRight(r, s, s.skill === "job" ? s.muscle : answerInWords(r, s)));
          if (s.skill !== "job") continue;
          const jobs = jobsFor(r, s.muscle);
          assert.equal(jobs.length, 4); assert.equal(new Set(jobs.map((x) => x.job)).size, 4);
          for (const j of jobs) assert.ok(on.has(j.id), j.id);
          assert.equal(jobs.filter((j) => isRight(r, s, j.id)).length, 1);
        }
      }
      assert.equal(scoreAttempt(perfect(r), r).total, 100);
      const none = scoreAttempt({ attemptId: ID, rows: [], answers: {}, events: [] }, r);
      assert.equal(none.total, 0); assert.equal(none.areas.reduce((t, a) => t + a.outOf, 0), 100);
      for (const a of none.areas) assert.ok(Math.abs(a.lost.reduce((t, l) => t + l.points, 0) - a.outOf) < 0.3 && a.points === 0, a.name);
      // A name that isn't on the list is still another bone's, never a slip.
      if (sex === "male" && list.list === "essentials") for (const b of r.set!) for (const x of every) if (x.id !== b.id && !b.also.includes(x.name)) assert.ok(!isRight(r, { id: `bone:${b.id}`, skill: "bone", muscle: b.id }, x.name) || !r.unlisted!.some((u) => u.name === x.name), `${x.name} / ${b.name}`);
    }
  }
});

test("a list: single names added and dropped", () => {
  const on = (id: string, add: string[], drop: string[], list: ListName = "essentials") => regionOn("male", id, { list, add, drop });
  const has = (r: Region) => [...r.set!, ...partsOf(r)].map((x) => x.id);
  assert.ok(!has(on("leg-bones", [], ["femur"])).some((id) => id.startsWith("femur")), "a bone takes its parts with it");
  assert.deepEqual(has(on("skull-bones", ["sphenoid"], [])).filter((x) => !has(on("skull-bones", [], [])).includes(x)), ["sphenoid"]);
  // One wedge of the foot by itself: it's named, and its group isn't.
  const foot = has(on("leg-bones", ["tarsals medial"], [], "standard"));
  assert.ok(foot.includes("tarsals medial") && !foot.includes("tarsals cuneiforms"));
  assert.equal(listSays({ list: "standard", add: ["ulna"], drop: ["hip", "rib"] }), "Standard, with 3 changes");
  assert.equal(listSays({ list: "essentials", add: ["ulna"], drop: [] }), "Essentials, with 1 change");
  assert.equal(listSays({ list: "extended", add: [], drop: [] }), "Extended");
  // Ids the lab doesn't know do nothing; nearly nothing left is still a fair, whole lab.
  const all = has(on("arm-bones", [], [])).filter((x) => x !== "ulna" && !x.startsWith("ulna "));
  const one = on("arm-bones", ["dragon wing"], [...all, "ulna olecranon"]);
  assert.deepEqual(has(one), ["ulna"]);
  assert.equal(stationsIn(one), 1);
  assert.equal(scoreAttempt(perfect(one), one).total, 100);
  assert.equal(scoreAttempt({ attemptId: ID, rows: [], answers: {}, events: [] }, one).total, 0);
  const areas = scoreAttempt(perfect(one), one).areas; assert.deepEqual(areas.map((a) => a.outOf), one.set![0].check ? [20, 20, 60] : [20, 80]);
});

test("a saved attempt is read with its own list; one without a list is the first version", () => {
  const full = REGIONS.find((r) => r.id === "skull-bones")!, id = "dissection-skull-bones";
  const kept = (x: Record<string, unknown>) => parseSavedDissection(saved(full, x), id, full);
  assert.equal(kept({}).list, null);
  assert.equal(kept({}).rows.length, 10);
  const e = kept({ bone_list: LISTS[0] });
  assert.deepEqual(e.list, LISTS[0]);
  assert.equal(e.rows.length, 7);
  for (const bad of ["standard", {}, { list: "all", add: [], drop: [] }, { list: "standard", add: [1], drop: [] }]) assert.throws(() => kept({ bone_list: bad }));
  const region = regionOn("male", "skull-bones", LISTS[0]), p = perfect(region);
  const done = parseSavedDissection(saved(full, { trials: p.rows, answers: p.answers, status: "handed_in", bone_list: LISTS[0] }), id, full);
  assert.equal(dissectionScoreFor(done, region).score?.total, 100);
  assert.equal(dissectionScoreFor(done, region).score?.version, scoringVersionOf(LISTS[0]));
  assert.equal(scoreAttempt(recordOf(kept({})), regionOn("male", "skull-bones", null)).version, scoringVersionOf(null));
  // Where the student is counts what's on the list.
  const at = (x: object) => dissectionProgress(id, { v: 1, sex: "male", zoomed: true, open: 0, most: 3, station: null, of: 7, asks: 9, ...x })!.label;
  assert.equal(at({}), "3 of 7 bones picked up");
  assert.match(at({ most: 7, station: 4 }), /5 of 9/);
  assert.equal(at({ most: 7, station: 9 }), "Ready to hand in");
});

test("the bone labs' first version is read exactly as it was", () => {
  // Worked out with the code as it was before there were lists (dc8414d1): what's asked, the choices, which names count, and the score of three attempts.
  const was: Record<string, string> = {"arm-bones": "9f8a64d4b1ed1811", "leg-bones": "b1de83d29c113cd6", "trunk-bones": "b5d2aedd1387bca6", "skull-bones": "61f9f7d9c6c8ab81", "abs": "ca741ef48e9534e5", "arm": "5b2f2605f3e42083", "forearm": "7343708d543e2e56", "thigh": "ae538be03a06703b", "leg": "2a4d6136caf10c94"};
  for (const [of, hash] of Object.entries(was)) {
    const r = regionOn("male", of, null), h = createHash("sha256"), put = (x: unknown) => h.update(JSON.stringify(x) + "\n");
    put(stepsOf(r).map((l) => [l.id, l.name, l.check && [l.check.ask, l.check.choices]]));
    if (r.set) for (const p of partsOf(r)) put([p.id, p.name, p.job, jobsFor(r, p.id).map((x) => [x.id, x.job])]);
    const names = r.set ? [...r.set, ...partsOf(r)].flatMap((x) => [x.name, ...x.also]) : r.muscles.map((m) => m.name);
    for (let i = 0; i < 3; i += 1) {
      const at = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, d = drawPractical(r, at);
      put(d.map((s) => [s, askedInWords(r, s), names.filter((n) => isRight(r, s, n))]));
      put(scoreAttempt({ attemptId: at, rows: [], answers: {}, events: [] }, r));
    }
    assert.equal(h.digest("hex").slice(0, 16), hash, of);
  }
});

test("a set of bones: every bone and part is in both bodies' models", () => {
  for (const sex of ["male", "female"] as const) for (const { id: of } of SETS) {
    const r = REGIONS_OF[sex].find((x) => x.id === of)!, all = gunzipSync(readFileSync(path.join(process.cwd(), "public/labs/dissection", `${r.file}.bin`)));
    const ids = (JSON.parse(all.subarray(4, 4 + all.readUInt32LE(0)).toString()) as { parts: { id: string }[] }).parts.map((p) => p.id);
    for (const id of [...r.bones, ...r.places.map((p) => p.id)]) assert.ok(ids.includes(id), `${sex}: ${id}`);
  }
});

test("a set of bones: names, slips, and what's at a part", () => {
  const ask = (skill: "bone" | "part" | "job", muscle: string) => ({ id: `${skill}:${muscle}`, skill, muscle });
  for (const yes of ["Olecranon", "the olecranon process", "olecrannon"]) assert.ok(isRight(BONES, ask("part", "ulna olecranon"), yes), yes);
  for (const yes of ["head", "radial head", "Head of the radius"]) assert.ok(isRight(BONES, ask("part", "radius head"), yes), yes);
  assert.ok(!isRight(BONES, ask("part", "radius head"), "humeral head"));
  assert.ok(isRight(BONES, ask("bone", "scapula"), "scapula") && !isRight(BONES, ask("bone", "carpals"), "metacarpals"));
  // The foot's bones aren't a misspelling of the hand's, nor the ulna's coronoid process of the scapula's coracoid.
  for (const [skill, id, no] of [["bone", "carpals", "tarsals"], ["bone", "metacarpals", "metatarsals"], ["part", "scapula coracoid", "coronoid process"], ["part", "humerus medial", "lateral epicondyle"]] as const) assert.ok(!isRight(BONES, ask(skill, id), no), no);
  for (const r of SETS) {
    for (const b of r.set!) for (const name of [b.name, `the ${b.name} bone`, ...b.also]) assert.ok(isRight(r, ask("bone", b.id), name), name);
    for (const p of partsOf(r)) for (const name of [p.name, ...p.also]) assert.ok(isRight(r, ask("part", p.id), name), name);
    // No bone's or part's own name is taken for another's, except the same words on another bone: the femur's medial condyle, and the tibia's.
    const things = [...r.set!, ...partsOf(r)];
    for (const a of things) for (const b of things) if (a !== b && !(b.also.includes(a.name.toLowerCase()) && boneOf(r, a.id) !== boneOf(r, b.id))) assert.ok(!isRight(r, ask(r.set!.includes(b as never) ? "bone" : "part", b.id), a.name), `${a.name} / ${b.name}`);
  }
  for (const p of partsOf(BONES)) {
    const s = ask("job", p.id), four = jobsFor(BONES, p.id);
    assert.equal(four.length, 4);
    assert.deepEqual(four, jobsFor(BONES, p.id));
    assert.deepEqual(four.filter((x) => isRight(BONES, s, x.id)).map((x) => x.id), [p.id]);
    assert.equal(gaveInWords(BONES, s, p.id), p.job);
    assert.equal(answerInWords(BONES, s), p.job);
    assert.match(askedInWords(BONES, ask("part", p.id)), new RegExp(boneOf(BONES, p.id)!.name.toLowerCase()));
  }
  assert.equal(gaveInWords(BONES, ask("job", "ulna olecranon"), "nonsense"), null);
});

test("bones: everyday names, small words left out, and one slip in a short name", () => {
  const ok = (set: string, skill: "bone" | "part", muscle: string, typed: string) => isRight(SETS.find((r) => r.id === `${set}-bones`)!, { id: `${skill}:${muscle}`, skill, muscle }, typed);
  for (const [set, skill, id, yes] of [
    ["arm", "part", "humerus head", "head of humerus"], ["arm", "part", "scapula spine", "spine of scapula"], ["trunk", "part", "lumbar body", "body of the vertebra"], ["trunk", "part", "lumbar body", "body of vertebra"], ["leg", "bone", "hip", "hipbone"], ["leg", "bone", "hip", "hib bone"],
    ["arm", "bone", "clavicle", "collarbone"], ["arm", "bone", "clavicle", "collar bone"], ["arm", "bone", "scapula", "shoulder blade"], ["arm", "bone", "scapula", "shoulderblade"], ["arm", "bone", "carpals", "wrist bones"], ["arm", "bone", "phalanges", "finger bones"], ["leg", "bone", "tarsals", "ankle bones"], ["leg", "part", "tarsals talus", "ankle bone"], ["leg", "bone", "tibia", "shinbone"], ["leg", "bone", "femur", "thighbone"],
    ["arm", "bone", "ulna", "unla"], ["arm", "bone", "ulna", "ulnna"], ["arm", "bone", "ulna", "ulnar"], ["trunk", "bone", "ribs", "ribbs"], ["trunk", "part", "cervical axis", "axes"], ["trunk", "part", "cervical dens", "denz"],
  ] as const) assert.ok(ok(set, skill, id, yes), `${yes}: ${id}`);
  for (const [set, skill, id, no] of [
    ["arm", "bone", "ulna", "una bone x"], ["arm", "bone", "ulna", "radius"], ["arm", "bone", "ulna", "un"], ["trunk", "part", "cervical axis", "atlas"], ["trunk", "part", "cervical dens", "de"], ["leg", "bone", "hip", "rib bone"], ["leg", "bone", "hip", "lip"], ["leg", "bone", "hip", "bone"], ["arm", "part", "humerus head", "head of radius"], ["arm", "part", "radius head", "head of humerus"], ["arm", "bone", "carpals", "ankle bones"], ["trunk", "part", "sternum body", "body of the vertebra"], ["trunk", "part", "lumbar body", "body of sternum"],
  ] as const) assert.ok(!ok(set, skill, id, no), `${no}: ${id}`);
});

test("the leg's bones: names that are close to others", () => {
  const LEGS = SETS.find((r) => r.id === "leg-bones")!, ask = (skill: "bone" | "part", muscle: string) => ({ id: `${skill}:${muscle}`, skill, muscle });
  for (const [skill, id, yes] of [["bone", "hip", "hip bone"], ["bone", "patella", "kneecap"], ["bone", "femur", "thigh bone"], ["part", "hip ilium", "illium"], ["part", "tarsals calcaneus", "heel bone"], ["part", "femur greater", "greater trocanter"], ["part", "tibia malleolus", "medial maleolus"]] as const) assert.ok(isRight(LEGS, ask(skill, id), yes), yes);
  // The ileum is part of the gut. Tibia and fibula, inner and outer, and the wrist's bones are never close enough.
  for (const [skill, id, no] of [["part", "hip ilium", "ileum"], ["part", "hip ilium", "ischium"], ["bone", "tibia", "fibula"], ["bone", "tarsals", "carpals"], ["bone", "tarsals", "metatarsals"], ["part", "tibia malleolus", "lateral malleolus"], ["part", "femur greater", "lesser trochanter"], ["part", "hip crest", "ilium"]] as const) assert.ok(!isRight(LEGS, ask(skill, id), no), no);
});

test("bones: every key part is labeled where it's really seen, near the part itself", () => {
  assert.equal(SIDES.length, 26);
  assert.deepEqual(SIDES[sideOf([0.1, 0.05, 0.98])], [0, 0, 1]);
  // Halfway between two sides, the one before stays.
  const front = sideOf([0, 0, 1]), slant = sideOf([0.7, 0, 0.7]), d: [number, number, number] = [Math.sin(0.4), 0, Math.cos(0.4)];
  assert.equal(sideOf(d, front), front); assert.equal(sideOf(d, slant), slant);
  for (const sex of ["male", "female"] as const) for (const { id } of SETS) {
    const r = REGIONS_OF[sex].find((x) => x.id === id)!, all = gunzipSync(readFileSync(path.join(process.cwd(), "public/labs/dissection", `${r.file}.bin`))), names = all.readUInt32LE(0);
    const info = JSON.parse(all.subarray(4, 4 + names).toString()) as { step: number; parts: { id: string; v: [number, number]; best?: number; see?: ([number, number, number] | null)[] }[] }, bin = all.subarray(4 + names);
    for (const place of r.places) {
      const p = info.parts.find((x) => x.id === place.id)!, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (let i = 0; i < p.v[1] * 3; i += 1) { const x = bin.readInt16LE(p.v[0] * 6 + i * 2); lo[i % 3] = Math.min(lo[i % 3], x); hi[i % 3] = Math.max(hi[i % 3], x); }
      assert.equal(p.see?.length, 26, `${r.file} ${p.id}`);
      assert.ok(p.see![p.best!], `${r.file} ${p.id} is seen from its best side`);
      for (const q of p.see!) if (q) for (const k of [0, 1, 2]) assert.ok(q[k] >= lo[k] - 2 && q[k] <= hi[k] + 2, `${r.file} ${p.id} points at itself`);
    }
  }
});

test("the spine and chest: names that are close to others", () => {
  const TRUNK = SETS.find((r) => r.id === "trunk-bones")!, ask = (skill: "bone" | "part", muscle: string) => ({ id: `${skill}:${muscle}`, skill, muscle });
  for (const [skill, id, yes] of [["bone", "lumbar", "lumbar"], ["bone", "coccyx", "tailbone"], ["bone", "sternum", "breast bone"], ["part", "lumbar disc", "disk"], ["part", "lumbar body", "body"], ["part", "sternum xiphoid", "xyphoid process"], ["part", "ribs floating", "floating rib"]] as const) assert.ok(isRight(TRUNK, ask(skill, id), yes), yes);
  for (const [skill, id, no] of [["bone", "cervical", "thoracic vertebrae"], ["bone", "sacrum", "sternum"], ["part", "cervical atlas", "axis"], ["part", "lumbar spinous", "transverse process"], ["part", "ribs true", "false ribs"], ["part", "sternum body", "body of a vertebra"]] as const) assert.ok(!isRight(TRUNK, ask(skill, id), no), no);
});

test("the skull: names that are close to others", () => {
  const SKULL = SETS.find((r) => r.id === "skull-bones")!, ask = (skill: "bone" | "part", muscle: string) => ({ id: `${skill}:${muscle}`, skill, muscle });
  for (const [skill, id, yes] of [["bone", "frontal", "frontal"], ["bone", "zygomatic", "cheek bone"], ["bone", "mandible", "lower jaw"], ["bone", "maxilla", "maxila"], ["bone", "sphenoid", "sphenoid"], ["part", "occipital foramen", "foramen magnum"], ["part", "frontal coronal", "coronal"], ["part", "frontal socket", "orbit"], ["part", "temporal canal", "external auditory meatus"], ["part", "mandible condyle", "condyle of the mandible"]] as const) assert.ok(isRight(SKULL, ask(skill, id), yes), yes);
  for (const [skill, id, no] of [["bone", "maxilla", "mandible"], ["bone", "maxilla", "jaw"], ["bone", "sphenoid", "ethmoid"], ["bone", "temporal", "parietal"], ["bone", "zygomatic", "zygomatic arch"], ["part", "frontal coronal", "sagittal suture"], ["part", "frontal sinus", "maxillary sinus"], ["part", "occipital condyles", "mandibular condyle"], ["part", "mandible condyle", "occipital condyle"], ["part", "temporal mastoid", "styloid process"]] as const) assert.ok(!isRight(SKULL, ask(skill, id), no), no);
});

test("a set of bones: picked up in any order, and it says so", () => {
  const rows = [{ layer: "ulna", opened: true, gave: [] }];
  const a = parseSavedDissection(saved(BONES, { trials: rows }), "dissection-arm-bones", BONES);
  assert.deepEqual(a.rows.filter((x) => x.opened).map((x) => x.layer), ["ulna"]);
  const score = scoreAttempt(recordOf(a), BONES).areas[0];
  assert.equal(score.name, "Bones");
  assert.equal(score.points, 2.5);
  assert.ok(score.lost.some((l) => l.why === "Humerus: not picked up"));
  const at = (x: object) => dissectionProgress("dissection-arm-bones", { v: 1, sex: "male", zoomed: true, open: 0, most: 0, station: null, ...x })!.label;
  assert.equal(at({ most: 3 }), "3 of 8 bones picked up");
  assert.equal(at({ most: 8 }), "Every bone picked up");
});

test("practice: the best round, unscored; nonsense is ignored", () => {
  const e = (right: unknown, asked: unknown) => ({ type: "practice_finished", detail: { right, asked } });
  assert.equal(practiceOf([]), null);
  assert.deepEqual(practiceOf([e(2, 5), e(4, 5), e(9, 5), e("x", 5), e(-1, 3)]), { rounds: 2, right: 4, asked: 5 });
});

test("a saved attempt: what belongs to the region is kept, the rest dropped", () => {
  const r = REGIONS.find((x) => x.id === "arm")!, check = r.layers.find((l) => l.check)!, station = drawPractical(r, ID)[0].id;
  const a = parseSavedDissection(saved(r, {
    trials: [{ layer: check.id, opened: true, gave: ["not a choice", ...check.check!.choices] }, { layer: "nowhere", opened: true }, 7],
    answers: { [station]: `  ${"x".repeat(200)}`, "name:nobody": "x" },
    resume_state: { v: 1, sex: "female", zoomed: true, open: 2, most: 2, station: null },
  }), "dissection-arm", r);
  assert.equal(a.rows.length, r.layers.length);
  assert.equal(a.rows.filter((x) => x.opened).length, 1);
  assert.deepEqual(a.rows.find((x) => x.layer === check.id)!.gave, check.check!.choices.slice(0, 2));
  assert.deepEqual(Object.keys(a.answers), [station]);
  assert.equal(a.answers[station].length, 80);
  assert.equal(a.resume?.sex, "female");
  assert.throws(() => parseSavedDissection(saved(r), "dissection-abs", r));
  assert.throws(() => parseSavedDissection(saved(r, { mode: "race" }), "dissection-arm", r));
  for (const bad of [null, 1, {}, { v: 2 }, { v: 1, sex: "x", zoomed: true, open: 0, most: 0, station: null }, { v: 1, sex: "male", zoomed: true, open: -1, most: 0, station: null }]) assert.equal(parseResumeState(bad), null);
});

test("scored from what was handed in, and only then", () => {
  const r = REGIONS[0], p = perfect(r), body = { trials: p.rows, answers: p.answers };
  const open = parseSavedDissection(saved(r, body), labIdOf(r.id), r);
  assert.deepEqual(dissectionScoreFor(open, r), { score: null, toStore: null });
  const done = parseSavedDissection(saved(r, { ...body, status: "handed_in" }), labIdOf(r.id), r);
  assert.equal(dissectionScoreFor(done, r).score?.total, 100);
  assert.equal(scoreAttempt(recordOf(done), r).total, 100);
  const stored = parseSavedDissection(saved(r, { ...body, status: "handed_in", score: { scoring_version: "1.0.0", total: 88, areas: [] } }), labIdOf(r.id), r);
  assert.equal(storedDissectionScore(stored.score!)?.total, 88);
});

test("the lab's page says where a student is", () => {
  const at = (x: object) => dissectionProgress("dissection-arm", { v: 1, sex: "male", zoomed: true, open: 0, most: 0, station: null, ...x });
  assert.match(at({ most: 3 })!.label, /4 of 7/);
  assert.match(at({ most: 7, station: 4 })!.label, /5 of 10/);
  assert.equal(at({ most: 7, station: 10 })!.label, "Ready to hand in");
});

test("the start card of each bone lab names its own bones", () => {
  const goal = (id: string) => { const { text } = dissectionBriefing(regionOn("male", id, null)).goal; return typeof text === "string" ? text : ""; };
  assert.equal(goal("arm-bones"), "Pick up the shoulder and arm bones one at a time, and learn their 15 key parts.");
  assert.equal(goal("leg-bones"), "Pick up the hip and leg bones one at a time, and learn their 18 key parts.");
  assert.equal(goal("trunk-bones"), "Pick up the spine and chest bones one at a time, and learn their 14 key parts.");
  assert.equal(goal("skull-bones"), "Pick up the skull bones one at a time, and learn their 13 key parts.");
});

test("Salty's guide: go in, every layer in order, then the practical, then hand in", () => {
  for (const r of REGIONS) {
    const script = dissectionGuide(r), start = { zoomed: false, most: 0, station: null as number | null };
    const g = createGuideStore(script, start);
    const label = (x: typeof start) => { g.observe(x); const t = currentTask(script, g.getState().guide); return t && resolve(t.label, x); };
    for (let i = 0; i < OPENING.length; i += 1) g.next();
    assert.match(label(start)!, /to go in$/);
    if (r.set) r.set.forEach((_, i) => assert.equal(label({ zoomed: true, most: i, station: null }), `Pick up a bone (${i} of ${r.set!.length} so far)`));
    r.layers.forEach((l, i) => assert.equal(label({ zoomed: true, most: i, station: null }), `Peel back: ${l.name[0].toLowerCase()}${l.name.slice(1)}`));
    const all = { zoomed: true, most: stepsOf(r).length };
    assert.match(label({ ...all, station: null })!, /practical/);
    assert.match(label({ ...all, station: 3 })!, /10 questions/);
    assert.match(label({ ...all, station: STATIONS })!, /hand in/);
  }
});
