// Student groups: mixing, moving, picking and grading them together
// (docs/some-students-design.md §4 and §5).
import assert from "node:assert/strict";
import test from "node:test";
import type { ClassWork } from "../class-content";
import { entryOf, groupRoster, shownName } from "../grader";
import { isPicking, moveStudent, seenLine, setLine, type GroupSet } from "../groups";
import { workFor } from "../list-work";
import { groupSizes, mixGroups, nextGroupName, placeOthers, sizesInWords, stillTogether } from "../mix-groups";
import { spotsLeft } from "../my-groups";

/** The same "random" numbers every run. */
function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
const ids = (n: number) => Array.from({ length: n }, (_, i) => `s${i + 1}`);

test("groups are as even as they can be", () => {
  assert.deepEqual(groupSizes(26, "size", 4), [4, 4, 4, 4, 4, 3, 3]);
  assert.equal(sizesInWords(groupSizes(26, "size", 4)), "5 groups of 4 and 2 groups of 3");
  assert.deepEqual(groupSizes(5, "count", 9), [1, 1, 1, 1, 1], "never an empty group");
  assert.deepEqual(groupSizes(0, "size", 4), []);
});

const klass = ids(24).map((id, i) => ({ id, level: i / 23 }));
const avg = (group: string[]) => group.reduce((sum, id) => sum + klass.find((k) => k.id === id)!.level, 0) / group.length;

for (const seed of [1, 7, 42]) {
  test(`mixing keeps apart who has to be, with everyone in one group (seed ${seed})`, () => {
    const apart: [string, string][] = [["s1", "s2"], ["s1", "s3"], ["s23", "s24"]];
    for (const how of ["mixed", "similar", "any"] as const) {
      const groups = mixGroups(klass, { by: "size", n: 4, how, apart, past: [] }, seeded(seed));
      assert.deepEqual(groups.flat().sort(), ids(24).sort());
      assert.deepEqual(stillTogether(groups, apart), [], how);
    }
  });

  test(`mixed levels are even across groups, similar levels are close within them (seed ${seed})`, () => {
    const mixed = mixGroups(klass, { by: "size", n: 4, how: "mixed", apart: [], past: [] }, seeded(seed)).map(avg);
    assert.ok(Math.max(...mixed) - Math.min(...mixed) < 0.15, mixed.join(" "));
    const similar = mixGroups(klass, { by: "size", n: 4, how: "similar", apart: [], past: [] }, seeded(seed));
    for (const g of similar) {
      const l = g.map((id) => avg([id]));
      assert.ok(Math.max(...l) - Math.min(...l) < 0.3, l.join(" "));
    }
  });
}

test("new partners when there's a way", () => {
  const past: [string, string, number][] = [["s1", "s2", 1], ["s3", "s4", 1]];
  const groups = mixGroups(ids(4).map((id) => ({ id, level: null })), { by: "size", n: 2, how: "any", apart: [], past }, seeded(3));
  assert.deepEqual(stillTogether(groups, past.map(([a, b]) => [a, b])), []);
});

test("too few groups to keep them apart is said, not hidden", () => {
  const groups = mixGroups(ids(3).map((id) => ({ id, level: null })), { by: "count", n: 1, how: "any", apart: [["s1", "s2"]], past: [] }, seeded(1));
  assert.deepEqual(stillTogether(groups, [["s1", "s2"]]), [["s1", "s2"]]);
});

test("the ones left over go to the smallest groups, then new ones", () => {
  assert.deepEqual(placeOthers([["a", "b"], ["c"]], ["d", "e"], null), [["a", "b", "e"], ["c", "d"]]);
  assert.deepEqual(placeOthers([["a", "b"]], ["c", "d"], 2), [["a", "b"], ["c", "d"]]);
});

test("a new group gets the first free name", () => {
  assert.equal(nextGroupName("Lab tables", "tables", ["Table 1", "table 3"]), "Table 2");
  assert.equal(nextGroupName("Project", "pick", []), "Team 1");
  assert.equal(nextGroupName("Reading circles", "tables", ["Group 1"]), "Group 2");
});

const set = (over: Partial<GroupSet>): GroupSet => ({ id: "x", name: "Lab tables", kind: "tables", studentsSee: true, maxSize: null, pickUntil: null, groups: [], left: [], ...over });
const one = [{ id: "g1", name: "Table 1", students: ["s1", "s2"] }, { id: "g2", name: "Table 2", students: ["s3"] }];

test("each set of groups in a line", () => {
  const now = Date.parse("2027-01-10T18:00:00Z");
  const teams = { kind: "pick" as const, name: "Project teams", pickUntil: "2027-01-12T07:59:00Z" };
  assert.equal(setLine(set({ groups: one, left: ["s4"] }), 4, now), "2 groups, 1 student in none");
  assert.equal(setLine(set({ kind: "list", left: ["s4"] }), 4, now), "3 students");
  assert.equal(setLine(set({ ...teams }), 4, now), "No teams yet");
  assert.equal(setLine(set({ ...teams, groups: one, left: ["s4"] }), 4, now), "1 student still to pick");
  assert.equal(setLine(set({ ...teams, groups: one, left: ["s4"], pickUntil: "2027-01-09T07:59:00Z" }), 4, now), "1 student without a team");
  assert.equal(isPicking(set(teams), now), true);
  assert.equal(seenLine(set({ kind: "list" })), "Only you see this list. Students never do.");
  assert.equal(seenLine(set({})), "Students see who's at their table.");
  assert.equal(seenLine(set({ studentsSee: false })), "Only you see these groups.");
});

test("moving a student takes them out of the group they were in", () => {
  assert.deepEqual(moveStudent(one, "s1", 1).map((g) => g.students), [["s2"], ["s3", "s1"]]);
  assert.deepEqual(moveStudent(one, "s1", -1).map((g) => g.students), [["s2"], ["s3"]]);
});

test("room on a team", () => {
  assert.equal(spotsLeft(1, 4), "3 spots left");
  assert.equal(spotsLeft(3, 4), "1 spot left");
  assert.equal(spotsLeft(5, 4), "Full");
});

test("a list's work: assigned there or not, never what's archived", () => {
  const at = (periodId: string, archived = false) => [{ id: `a-${periodId}`, periodId, archived }];
  const content = {
    course: { id: "c" },
    activities: [{ activityId: "x1", reviewId: "r1", title: "Practice 2", archived: false, assignments: at("p1") }, { activityId: "x2", reviewId: "r2", title: "Old", archived: true, assignments: [] }],
    tests: [{ activityId: "x3", testId: "t1", title: "Practice 10", kind: "quiz", archived: false, assignments: at("p2") }],
    videos: [{ activityId: "x4", videoId: "v1", title: "Closed here", archived: false, assignments: at("p1", true) }],
    handIns: [], labs: [],
  } as unknown as ClassWork;
  const work = workFor(content, "p1", "g1");
  assert.deepEqual(work.map((w) => [w.title, w.assignmentId]), [["Practice 2", "a-p1"], ["Practice 10", null]]);
  for (const w of work) assert.match(w.href, /[?&]for=g1$/);
});

const kid = (id: string, over = {}) => ({ studentId: id, name: `Kid ${id}`, versionId: null as string | null, graded: false, late: false, same: null as { id: string; group: string; by: boolean } | null, ...over });

test("a group's hand-in is one entry to grade", () => {
  const table = (by: boolean) => ({ id: "v1", group: "Table 1", by });
  const roster = groupRoster([
    kid("a", { versionId: "v1", graded: true, same: table(false) }),
    kid("b", { versionId: "v1", same: table(true), late: true }),
    kid("c", { versionId: "v1", graded: true, excused: true, same: table(false) }),
    kid("d", { versionId: "v2" }),
  ]);
  assert.deepEqual(roster.map((r) => [r.studentId, r.name, r.graded, r.late]), [["b", "Table 1", false, true], ["d", "Kid d", false, false]]);
  assert.equal(entryOf(roster, "c")?.studentId, "b", "opened from any of its students");
  assert.equal(entryOf(roster, "z"), null);
  assert.equal(shownName(roster, "b", true), "Group 1");
  assert.equal(shownName(roster, "d", true), "Student 2");
});

test("a group is graded once everyone who was there is", () => {
  const same = { id: "v1", group: "Table 1", by: true };
  const roster = groupRoster([kid("a", { versionId: "v1", graded: true, same }), kid("b", { versionId: "v1", excused: true, same: { ...same, by: false } })]);
  assert.equal(roster[0].graded, true);
  assert.equal(roster[0].excused, false);
});
