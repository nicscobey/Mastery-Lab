// Who gets a piece of work, in words and as sent from the browser
// (docs/some-students-design.md §2 and §3).
import assert from "node:assert/strict";
import test from "node:test";
import {
  byLastName, cleanOtherDates, cleanWho, EVERYONE, groupDates, nameList, otherDatesProblem, ownDates, sameGroup, shortNames, startedWords, tidyWho, whoGets, whoSentence, whoWords,
  type Who, type WhoPick,
} from "../who";

const kids = ["Ana Ruiz", "Ben Cole", "Cam Diaz"].map((name, i) => ({ id: `s${i + 1}`, name }));
const only = (...ids: string[]): Who => ({ mode: "only", ids, groupId: null });
const except = (...ids: string[]): Who => ({ mode: "except", ids, groupId: null });

test("names in a sentence, and the first few of many", () => {
  assert.equal(nameList([]), "");
  assert.equal(nameList(["Ana"]), "Ana");
  assert.equal(nameList(["Ana", "Ben", "Cam"]), "Ana, Ben and Cam");
  assert.equal(shortNames(["a", "b", "c"], 2), "a, b and c", "one more isn't worth cutting");
  assert.equal(shortNames(["a", "b", "c", "d"], 2), "a, b and 2 more");
  assert.deepEqual([...kids].sort(byLastName).map((k) => k.name), ["Ben Cole", "Cam Diaz", "Ana Ruiz"]);
});

test("who gets it", () => {
  assert.deepEqual(whoGets(EVERYONE, kids).length, 3);
  assert.deepEqual(whoGets(except("s2"), kids).map((k) => k.id), ["s1", "s3"]);
  assert.deepEqual(whoGets(only("s2"), kids).map((k) => k.id), ["s2"]);
});

test("students who left the period are dropped, and nobody left to leave out means everyone", () => {
  assert.deepEqual(tidyWho(except("gone"), kids), EVERYONE);
  assert.deepEqual(tidyWho(only("gone", "s1"), kids), only("s1"));
  assert.deepEqual(tidyWho({ mode: "only", ids: ["s1"], groupId: "g" }, kids).groupId, "g");
});

test("the words in the row and in the pop-up", () => {
  assert.deepEqual(whoWords(EVERYONE, kids), { main: "Everyone", sub: "3 students, and anyone who joins later" });
  assert.deepEqual(whoWords(except("s2"), kids), { main: "Everyone except 1", sub: "Not Ben Cole" });
  assert.deepEqual(whoWords(only("s1", "s3"), kids), { main: "Only 2 students", sub: "Ana Ruiz and Cam Diaz" });
  assert.equal(whoSentence(except("s2"), kids, "Period 2"), "2 students get it, and so does anyone who joins Period 2 later. The student you chose won't see it, and it won't count for them.");
  assert.equal(
    whoSentence(only("s2"), kids, "Period 2"),
    "The other 2 won't see it. It never shows as missing or counts in their grade. A student who joins later won't get it unless you add them.",
  );
  assert.equal(whoSentence(only(), kids, "Period 2"), "", "nobody chosen yet");
});

test("a list is offered only when these are exactly its students", () => {
  const pick = (key: string, groupId: string | null, ids: string[]): WhoPick => ({ key, label: key, kind: "list", groupId, ids });
  const picks = [pick("score", null, ["s1"]), pick("empty", "g0", []), pick("list", "g1", ["s1", "s2"])];
  assert.equal(sameGroup(["s2", "s1"], picks)?.key, "list");
  assert.equal(sameGroup(["s1"], picks), null, "a score isn't a list to keep up with");
  assert.equal(sameGroup([], picks), null);
});

const now = Date.parse("2027-01-10T18:00:00Z");
const usual = { opensAt: "2027-01-11T16:00:00Z", dueAt: "2027-01-14T07:59:00Z" };
const dates = (opensAt: string | null, dueAt: string | null, locksAt: string | null = null) => ({ opensAt, dueAt, locksAt });

test("dates of their own that can't work are explained", () => {
  assert.equal(otherDatesProblem(dates(null, "2027-01-16T07:59:00Z"), usual, "practice", now), null);
  assert.equal(otherDatesProblem(dates(null, null), usual, "practice", now), "Give them a different time to open or to be due.");
  assert.equal(otherDatesProblem(dates("2027-01-15T16:00:00Z", null), usual, "video", now), "It has to be due after it opens for them.");
  assert.equal(otherDatesProblem(dates(null, "2027-01-13T07:59:00Z"), usual, "practice", now), "Their due time has to be later than everyone else's.");
  assert.equal(otherDatesProblem(dates(null, "2027-01-13T07:59:00Z"), usual, "test", now), null, "a test can be earlier for some");
  assert.equal(otherDatesProblem(dates(null, "2027-01-16T07:59:00Z", "2027-01-15T07:59:00Z"), usual, "practice", now), "Their grade can't lock before it's due.");
  assert.equal(otherDatesProblem(dates("2027-01-08T16:00:00Z", "2027-01-09T07:59:00Z"), usual, "test", now), "Their due time has passed.");
  assert.equal(otherDatesProblem(dates("2027-01-12T16:00:00Z", null), usual, "test", now), "Choose when it's due for them.");
  assert.equal(otherDatesProblem(dates(null, "2027-01-16T07:59:00Z"), { opensAt: null, dueAt: null }, "lab", now), "Give the period a due time first.");
});

test("a time that's the same as everyone's isn't their own", () => {
  const d = { ids: ["s1"], ...dates("2027-01-11T16:00:00.000Z", "2027-01-16T07:59:00Z") };
  assert.equal(ownDates(d, usual, "practice").opensAt, null);
  assert.equal(ownDates(d, usual, "test").opensAt, d.opensAt, "a test keeps its whole window");
});

test("students with the same dates are shown together", () => {
  const rows = [{ id: "s1", ...dates(null, "2027-01-16T07:59:00Z") }, { id: "s2", ...dates(null, null) }, { id: "s3", ...dates(null, "2027-01-16T07:59:00.000Z") }];
  assert.deepEqual(groupDates(rows).map((g) => g.ids), [["s1", "s3"]]);
});

test("what the browser sends is checked", () => {
  const isId = (v: string) => /^s\d$/.test(v);
  assert.deepEqual(cleanWho({ mode: "all", ids: ["x"] }, isId), EVERYONE);
  assert.deepEqual(cleanWho({ mode: "only", ids: ["s1", "s1"] }, isId), only("s1"));
  assert.equal(cleanWho({ mode: "only", ids: [] }, isId), null);
  assert.equal(cleanWho({ mode: "only", ids: ["nope"] }, isId), null);
  assert.equal(cleanWho({ mode: "only", ids: ["s1"], groupId: "nope" }, isId), null);
  assert.equal(cleanWho("all", isId), null);
  assert.deepEqual(cleanOtherDates({ ids: ["s1"], ...dates(null, "2027-01-16T07:59:00Z") }, isId), { ids: ["s1"], ...dates(null, "2027-01-16T07:59:00Z") });
  assert.equal(cleanOtherDates({ ids: ["s1"], opensAt: "soon", dueAt: null, locksAt: null }, isId), null);
});

test("what someone has done already, before their work is taken away", () => {
  const s = { student_id: "s1", name: "Sam Lee", answered: 6, total: 20, done: false, scored: false };
  assert.equal(startedWords(s, "the Unit 4 test"), "Sam Lee has already answered 6 of 20 questions on the Unit 4 test.");
  assert.equal(startedWords({ ...s, done: true }, "the Unit 4 test"), "Sam Lee has already finished the Unit 4 test.");
  assert.equal(startedWords({ ...s, answered: null }, "Density lab"), "Sam Lee has already started Density lab.");
});
