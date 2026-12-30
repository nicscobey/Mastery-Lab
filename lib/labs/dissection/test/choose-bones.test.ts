import assert from "node:assert/strict";
import test from "node:test";
import { LIST_NAMES, listSays, STANDARD, type BoneList } from "../bones";
import { idsOn, listOf, movedTo, plain, PLACES, sameList, sizeOf, sizeSays, ticked } from "../choose-bones";

const ALL = PLACES.flatMap((p) => p.bones.flatMap((b) => [b.id, ...b.parts.map((x) => x.id)]));
const same = (a: Set<string>, b: Set<string>) => assert.deepEqual([...a].sort(), [...b].sort());
/** The same "random" numbers every time. */
const dice = (seed: number) => () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646;

test("the three lists, and what the picker says of them", () => {
  assert.deepEqual(LIST_NAMES.map((l) => sizeSays(sizeOf(plain(l)))), ["30 bones and 22 parts", "45 bones and 56 parts", "55 bones and 81 parts"]);
  assert.equal(sizeSays(sizeOf(plain("essentials"), "skull-bones")), "7 bones and 2 parts");
  for (const l of LIST_NAMES) assert.deepEqual(listOf(l, idsOn(plain(l))), plain(l));
});

test("a tick puts exactly that name on the list, and an untick takes it off", () => {
  for (const l of LIST_NAMES) for (const id of ALL) {
    const on = idsOn(plain(l)).has(id), next = ticked(plain(l), id, !on);
    assert.equal(idsOn(next).has(id), !on, `${id} on ${l}`);
    // Back again: a bone comes back with its parts.
    if (on && !id.includes("cuneiform")) assert.ok(sameList(ticked(next, id, true), plain(l)), `${id} back on ${l}`);
  }
});

test("a bone takes its parts along, and a part brings its bone", () => {
  const none = ticked(STANDARD, "femur", false);
  assert.deepEqual(none, { list: "standard", add: [], drop: ["femur"] });
  assert.equal(listSays(none), "Standard, with 1 change");
  const part = PLACES.flatMap((p) => p.bones).find((b) => b.id === "femur")!.parts[0].id, one = ticked(none, part, true);
  assert.deepEqual([...idsOn(one)].filter((id) => id.startsWith("femur")).sort(), ["femur", part].sort());
});

test("the cuneiforms are named as one or one by one, never both", () => {
  const group = "tarsals cuneiforms", pieces = PLACES.flatMap((p) => p.bones.flatMap((b) => b.parts)).filter((p) => p.of === group).map((p) => p.id);
  const one = idsOn(ticked(STANDARD, pieces[0], true));
  assert.ok(one.has(pieces[0]) && !one.has(group));
  const all = idsOn(ticked(plain("extended"), group, true));
  assert.ok(all.has(group) && !pieces.some((p) => all.has(p)));
  // With every piece unticked, the group doesn't come back by itself.
  const left = idsOn(pieces.reduce((l, p) => ticked(l, p, false), plain("extended")));
  assert.ok(!left.has(group) && !pieces.some((p) => left.has(p)));
});

test("whatever is ticked, the list says exactly that, and another list keeps the changes", () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const roll = dice(seed * 7919), pick = <T,>(xs: readonly T[]) => xs[Math.floor(roll() * xs.length)];
    let list: BoneList = plain(pick(LIST_NAMES));
    for (let i = 0; i < 12; i += 1) {
      const id = pick(ALL), on = !idsOn(list).has(id);
      list = ticked(list, id, on);
      assert.equal(idsOn(list).has(id), on);
      same(idsOn(listOf(list.list, idsOn(list))), idsOn(list));
      // Each name once: the database refuses a name that's added and dropped.
      const both = [...list.add, ...list.drop];
      assert.equal(new Set(both).size, both.length);
    }
    const from = idsOn(plain(list.list)), now = idsOn(list);
    for (const to of LIST_NAMES) {
      const next = idsOn(movedTo(list, to));
      for (const id of ALL) if (now.has(id) && !from.has(id) && !ALL.some((x) => x.includes("cuneiform") && x === id)) assert.ok(next.has(id), `${id} stays added on ${to}`);
      for (const b of PLACES.flatMap((p) => p.bones)) if (from.has(b.id) && !now.has(b.id)) assert.ok(!next.has(b.id), `${b.id} stays dropped on ${to}`);
    }
  }
});
