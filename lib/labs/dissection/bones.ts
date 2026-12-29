import type { Check, Region } from "./region";

// A set of bones is a region too: it lies on the same body, and has the same
// practice, practical and score. In place of layers and muscles it has bones
// to pick up, each with its key parts. A new set is one more file in regions/
// and its marks in demo/anatomy/bones.mjs.
// A file has every bone and part there is. Which of them a class learns is its
// list (Nic, 2026-12-28): Essentials, Standard or Extended, each with
// everything in the one before it, and any single name added or dropped.

export const LIST_NAMES = ["essentials", "standard", "extended"] as const;
export type ListName = (typeof LIST_NAMES)[number];
export const LIST_CALLED: Record<ListName, string> = { essentials: "Essentials", standard: "Standard", extended: "Extended" };
/** A class's list: one of the three, with the ids of single bones and parts added to it or dropped from it. */
export type BoneList = { list: ListName; add: readonly string[]; drop: readonly string[] };
export const STANDARD: BoneList = { list: "standard", add: [], drop: [] };

/** `on`: the first list it's on (Essentials unless given). `later`: it wasn't in the lab's first version, whose attempts are still read as they were. */
type Listed = { on?: ListName; later?: true };
export type BonePart = Listed & { id: string; name: string; also: string[]; /** What's there, in one line: what joins, pulls or can be felt. No two are the same. */ job: string; /** A whole bone of a group: the talus is one of the tarsals. */ bone?: true; many?: boolean; /** It's a piece of this other one, which isn't shown beside its pieces. */ of?: string };
export type Bone = Listed & { id: string; name: string; also: string[]; says: string; parts: BonePart[]; check?: Check; /** Asked instead when its check names a bone or part that isn't on the list. */ easier?: Check; /** A group: "the carpals are", not "is". */ many?: boolean; /** Where the student is when it's picked up, in the model's own directions (left, up, front). From the front unless given. */ from?: [number, number, number] };

type Given = Pick<Region, "id" | "name" | "file" | "tag" | "scale" | "on" | "onArm" | "over" | "wide" | "long" | "hello" | "bottom" | "note"> & { set: Bone[] };
/** Every bone and part there is; `listed` leaves only a class's. */
export function boneSet(given: Given): Region {
  return {
    ...given, center: [0, 0, 0], clear: true, back: true, layers: [], muscles: [], under: [], whole: [], labels: [],
    // All of them are drawn, also the ones that aren't on a list.
    bones: given.set.map((b) => b.id), ...naming(given.set),
  };
}
const naming = (set: Bone[]) => ({ called: Object.fromEntries(set.map((b) => [b.id, b.name])), places: set.flatMap((b) => b.parts.map(({ id, name }) => ({ id, name }))) });

/** A set with only what's on a list. No list: the lab's first version, for the attempts made then. */
export function listed(region: Region, list: BoneList | null): Region {
  if (!region.set) return region;
  const rank = (n: ListName) => LIST_NAMES.indexOf(n);
  const on = (x: Listed & { id: string }) => (!list ? !x.later : list.add.includes(x.id) || (!list.drop.includes(x.id) && rank(x.on ?? "essentials") <= rank(list.list)));
  const set = region.set.flatMap((b): Bone[] => {
    // A part that was added brings its bone; a bone that was dropped takes its parts along.
    const added = !!list && b.parts.some((p) => list.add.includes(p.id));
    if (!on(b) && !added) return [];
    const kept = b.parts.filter((p) => (on(b) ? on(p) : list!.add.includes(p.id)));
    const parts = kept.filter((p) => !kept.some((x) => x.of === p.id));
    // The first version counted the bones of a group as its parts.
    return [{ ...b, parts: list ? parts : parts.map((p) => ({ ...p, bone: undefined })) }];
  });
  const has = new Set(set.flatMap((b) => [b.id, ...b.parts.map((p) => p.id)]));
  // A question that names something the class doesn't learn is left out.
  const asked = set.map((b) => ({ ...b, check: [b.check, b.easier].find((c) => c && (c.uses ?? []).every((id) => has.has(id))) }));
  return { ...region, set: asked, ...naming(set), unlisted: list ? [...region.set, ...partsOf(region)].filter((x) => !has.has(x.id)) : [] };
}
export const partsOf = (r: Region) => (r.set ?? []).flatMap((b) => b.parts);
export const boneOf = (r: Region, partId: string) => (r.set ?? []).find((b) => b.id === partId || b.parts.some((p) => p.id === partId));
/** The bones there are to name, also the ones inside a group; and the parts that aren't bones themselves. */
export const bonesIn = (r: Region) => (r.set ?? []).flatMap((b) => [b, ...b.parts.filter((p) => p.bone)]);
export const partsIn = (r: Region) => partsOf(r).filter((p) => !p.bone);
/** "5 bones", "3 key parts", "2 bones and 1 key part": what's marked on a bone or a group. */
export function countOf(parts: readonly BonePart[]) {
  const bones = parts.filter((p) => p.bone).length, rest = parts.length - bones, some = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? "" : "s"}`] : []);
  return [...some(bones, "bone"), ...some(rest, "key part")].join(" and ");
}

const isIds = (x: unknown): x is string[] => Array.isArray(x) && x.length <= 200 && x.every((id) => typeof id === "string");
/** A list as the database has it. Undefined if it isn't one. */
export function parseList(x: unknown): BoneList | null | undefined {
  if (x === null || x === undefined) return null;
  if (typeof x !== "object") return undefined;
  const { list, add, drop } = x as Record<string, unknown>;
  return (LIST_NAMES as readonly unknown[]).includes(list) && isIds(add) && isIds(drop) ? { list: list as ListName, add, drop } : undefined;
}
/** "Standard", or "Standard, with 3 changes". */
export const listSays = ({ list, add, drop }: BoneList) => { const n = add.length + drop.length; return `${LIST_CALLED[list]}${n ? `, with ${n} ${n === 1 ? "change" : "changes"}` : ""}`; };
