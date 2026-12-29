import type { Check, Region } from "./region";

// A set of bones is a region too: it lies on the same body, and has the same
// practice, practical and score. In place of layers and muscles it has bones
// to pick up, each with its key parts. A new set is one more file in regions/
// and its marks in demo/anatomy/bones.mjs.

export type Level = "high school" | "college";
/** Which parts the lab teaches. College has all of them. */
const TEACHES: Level = "high school";

export type BonePart = { id: string; name: string; also: string[]; /** What's there, in one line: what joins, pulls or can be felt. No two are the same. */ job: string; /** High school unless given. */ level?: Level };
export type Bone = { id: string; name: string; also: string[]; says: string; parts: BonePart[]; check?: Check; /** A group: "the carpals are", not "is". */ many?: boolean; /** Where the student is when it's picked up, in the model's own directions (left, up, front). From the front unless given. */ from?: [number, number, number] };

type Given = Pick<Region, "id" | "name" | "file" | "tag" | "scale" | "on" | "onArm" | "over" | "wide" | "long" | "hello" | "bottom" | "note"> & { set: Bone[] };
export function boneSet(given: Given, teaches: Level = TEACHES): Region {
  const set = given.set.map((b) => ({ ...b, parts: b.parts.filter((p) => teaches === "college" || p.level !== "college") }));
  return {
    ...given, set, center: [0, 0, 0], clear: true, back: true, layers: [], muscles: [], under: [], whole: [], labels: [],
    bones: set.map((b) => b.id), called: Object.fromEntries(set.map((b) => [b.id, b.name])),
    places: set.flatMap((b) => b.parts.map(({ id, name }) => ({ id, name }))),
  };
}
export const partsOf = (r: Region) => (r.set ?? []).flatMap((b) => b.parts);
export const boneOf = (r: Region, partId: string) => (r.set ?? []).find((b) => b.id === partId || b.parts.some((p) => p.id === partId));
