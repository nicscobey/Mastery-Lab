import { bonesIn, LIST_NAMES, listed, partsIn, STANDARD, type Bone, type BoneList, type ListName } from "./bones";
import { REGIONS } from "./regions";

// Picking a class's bone list (docs/labs/dissection-lab.md, "Bone lists"):
// one of the three, then single names ticked or unticked. A tick always means
// the name is included. Pure: unit-tested in test/choose-bones.test.ts.

/** The bone labs from head to foot, and what each is called in the picker. */
export const PLACES = [
  { id: "skull-bones", name: "Skull" },
  { id: "trunk-bones", name: "Spine and chest" },
  { id: "arm-bones", name: "Shoulder, arm and hand" },
  { id: "leg-bones", name: "Hip, leg and foot" },
].map((p) => ({ ...p, bones: REGIONS.find((r) => r.id === p.id)!.set! }));

const BONES: readonly Bone[] = PLACES.flatMap((p) => p.bones);
export const plain = (list: ListName): BoneList => ({ ...STANDARD, list });

/** Every id on a list. */
export function idsOn(list: BoneList): Set<string> {
  return new Set(PLACES.flatMap((p) => listed(REGIONS.find((r) => r.id === p.id)!, list).set!.flatMap((b) => [b.id, ...b.parts.map((x) => x.id)])));
}
/** How many bones and parts a list has: in one bone lab, or in all of them. */
export function sizeOf(list: BoneList, place?: string) {
  const on = REGIONS.filter((r) => r.set && (!place || r.id === place)).map((r) => listed(r, list));
  return { bones: on.reduce((n, r) => n + bonesIn(r).length, 0), parts: on.reduce((n, r) => n + partsIn(r).length, 0) };
}
/** "45 bones and 56 parts". */
export function sizeSays({ bones, parts }: { bones: number; parts: number }) {
  return `${bones} ${bones === 1 ? "bone" : "bones"} and ${parts} ${parts === 1 ? "part" : "parts"}`;
}

/** The three lists' own names for this bone, whatever a class changed. */
const has = (list: ListName, x: { on?: ListName }) => LIST_NAMES.indexOf(x.on ?? "essentials") <= LIST_NAMES.indexOf(list);

/** The list with exactly these names on it, in the fewest changes. A part needs its bone, and a group isn't kept beside its own pieces. */
export function listOf(list: ListName, wanted: ReadonlySet<string>): BoneList {
  const add: string[] = [], drop: string[] = [];
  for (const b of BONES) {
    const parts = b.parts.filter((p) => wanted.has(p.id));
    if (!wanted.has(b.id) && parts.length === 0) {
      if (has(list, b)) drop.push(b.id);
      continue;
    }
    // A group whose pieces are named is left out by itself.
    const more = parts.filter((p) => !has(list, p)).map((p) => p.id), less = b.parts.filter((p) => has(list, p) && !wanted.has(p.id) && !parts.some((x) => x.of === p.id)).map((p) => p.id);
    const kept = { add: [...(has(list, b) ? [] : [b.id]), ...more], drop: less };
    // Or without the bone, and with each of its parts: they bring it back.
    const alone = { add: parts.map((p) => p.id), drop: has(list, b) ? [b.id] : [] };
    const best = parts.length > 0 && alone.add.length + alone.drop.length < kept.add.length + kept.drop.length ? alone : kept;
    add.push(...best.add);
    drop.push(...best.drop);
  }
  return { list, add, drop };
}

/** A name ticked or unticked. A bone brings its parts on this list, and takes all of them away; a part brings its bone. */
export function ticked(list: BoneList, id: string, on: boolean): BoneList {
  const b = BONES.find((x) => x.id === id || x.parts.some((p) => p.id === id));
  if (!b) return list;
  const wanted = idsOn(list), part = b.parts.find((p) => p.id === id);
  if (part && on) {
    wanted.add(b.id).add(id);
    // The three cuneiforms as one, or one by one: not both.
    for (const p of b.parts) if (p.of === id || p.id === part.of) wanted.delete(p.id);
  } else if (part) wanted.delete(id);
  else {
    for (const p of b.parts) wanted.delete(p.id);
    if (on) for (const p of b.parts) if (has(list.list, p) && !b.parts.some((x) => x.of === p.id && has(list.list, x))) wanted.add(p.id);
    if (on) wanted.add(id);
    else wanted.delete(id);
  }
  return listOf(list.list, wanted);
}

/** Another of the three lists. The teacher's own changes stay. */
export function movedTo(list: BoneList, to: ListName): BoneList {
  const was = idsOn(plain(list.list)), now = idsOn(list), wanted = idsOn(plain(to));
  for (const b of BONES) {
    for (const x of [b, ...b.parts]) {
      if (now.has(x.id) && !was.has(x.id)) wanted.add(x.id);
      if (!now.has(x.id) && was.has(x.id)) wanted.delete(x.id);
    }
    if (!wanted.has(b.id)) {
      if (now.has(b.id) && b.parts.some((p) => wanted.has(p.id))) wanted.add(b.id);
      else for (const p of b.parts) wanted.delete(p.id);
    }
    for (const p of b.parts) if (p.of && wanted.has(p.id)) wanted.delete(p.of);
  }
  return listOf(to, wanted);
}
export const sameList = (a: BoneList, b: BoneList) => a.list === b.list && [...a.add].sort().join() === [...b.add].sort().join() && [...a.drop].sort().join() === [...b.drop].sort().join();
