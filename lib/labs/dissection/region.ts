import type { Bone, BonePart } from "./bones";

// What the dissection table needs to know about one region of the body. The
// table, its cards, its practice, its practical and its score are the same for
// all of them: a region is its layers, from the outside in, and what each
// muscle does and where it attaches. A new one is one more file in regions/,
// its models (demo/anatomy/regions.mjs makes them), one line in regions.ts and
// one in a migration (private.lab_is_available). See README.md.
// Positions are in the body's own millimeters, as in regions.mjs.

/** How a layer comes away: a fold that travels along a path, then stays open `open` degrees. */
export type Fold =
  | { kind: "round"; /** Degrees from the front: the free edge, and where it stays joined. */ from: number; to: number; /** How far forward the line it goes round is. */ middle: number; r: number; open: number; bend: number }
  | { kind: "flat"; from: [number, number, number]; to: [number, number, number]; /** From the join to the free edge, and out of the body. */ along: [number, number, number]; out: [number, number, number]; open: number; bend: number };
/** What the body does when a muscle shortens: turns about a point (degrees), a little more at each height from `low` to `high`; and the belly drawn in. */
export type Motion = { turns: { axis: [number, number, number]; at: [number, number, number]; low: number; high: number; by: number; /** Bones, and places on them, turn as one piece or not at all, whatever their height. */ whole?: string[]; none?: string[] }[]; squeeze?: number; /** Rests bent, and the muscle straightens it. */ undo?: boolean };
export type Muscle = {
  id: string; name: string; also: string[];
  /** One plain line: which way its fibers run, and how to remember it. */
  fibers: string;
  action: string; originSays: string; insertionSays: string;
  origin: string[]; insertion: string[];
  motion: Motion;
  /** Colored as its end when this near the bone, mm (9 unless given). */
  near?: number;
};
export type Check = { /** The bones and parts it names, besides the one it belongs to: it's only asked when all of them are on the class's list. */ uses?: string[]; ask: string; choices: [string, string, string]; right: string; clue: string };
export type Layer = { id: string; name: string; part: string; /** The whole muscle, when `part` is only what folds: long tendons stay in the hand. */ full?: string; muscle?: string; fold: Fold; /** Where the hand takes hold, mm. */ grip: [number, number, number]; /** Said when it comes away. */ says: string; /** One quick question once it is off. The first choice is the right one. */ check?: Check; /** The body is turned this far on the board to reach it (degrees). */ turn?: number };
export type Region = {
  id: string; name: string; file: string;
  /** Said when it is chosen. */
  hello: string;
  scale: number; center: [number, number, number];
  /** Where it is on the body, mm: the body's point at its middle, and how far it was turned to stand upright (radians). */
  on: { at: [number, number, number]; tilt: number; /** And how far it reached forward. */ pitch?: number };
  /** Names on the table, each while that many layers are open (from, to). */
  labels: { text: string; at: [number, number, number]; from: number; to: number }[];
  /** What stays on the table under the layers. */
  under: string[];
  /** The other side, left as it was. */
  whole: string[];
  bones: string[];
  /** Bones in skin that isn’t peeled back: not drawn while the layers are on the table, or they’d show through it. */
  hidden?: string[];
  /** What the parts under the layers, and the bones, are called when pointed at. */
  called: Record<string, string>;
  /** How far over its middle its name's line ends on the whole body, mm. */
  tag: number;
  /** It goes with the left arm when the body is turned over. */
  onArm?: boolean;
  /** It’s on the left leg: that leg’s own skin is never cleared away, and for the upper part the hip cloth is folded back. */
  leg?: "upper" | "lower";
  /** Whether other parts of the body can stand in front of it from any side, and are cleared away; if not, only from behind. */
  clear: boolean;
  /** How far round its middle the region reaches, mm: nothing else of the body is drawn in front of that. */
  wide: number;
  /** And how far up and down from its middle, mm. */
  long: number;
  /** Some of the places are on the back. */
  back?: boolean;
  layers: Layer[]; muscles: Muscle[];
  /** A set of bones to pick up (bones.ts): then there are no layers or muscles. */
  set?: Bone[];
  /** The names that aren’t on the class’s list: they’re still another bone’s, not a slip in spelling. */
  unlisted?: readonly { name: string; also: string[] }[];
  /** What’s true of other key parts on the class’s list, for a set with too few of its own to choose from. */
  more?: readonly BonePart[];
  /** The regions whose skin lies over these bones: clicking it goes here, when they aren’t offered themselves. */
  over?: string[];
  /** The places a muscle can attach, as clicked in practice. */
  places: { id: string; name: string }[];
  /** Said when all the layers are open. */
  bottom: string;
  note: string;
};

/** Where a limb lies on the table (placed.ts). */
export const laid = (p: { at: number[]; tilt: number; pitch: number }): Region["on"] => ({ ...p, at: p.at as [number, number, number] });
/** What there is to do in a region, each with its row in a saved attempt: its layers to peel back, or its bones to pick up. */
export const stepsOf = (r: Region): readonly { id: string; name: string; check?: Check }[] => r.set ?? r.layers;
/** What a part is called when it's pointed at. */
export const nameOf = (r: Region, id: string) => r.layers.find((l) => l.id === id)?.name ?? r.places.find((p) => p.id === id)?.name ?? r.called[id] ?? null;
/** What Tab goes through: the parts with a name in sight now. */
export const inSight = (r: Region, open: number, bone?: string | null) => r.set ? (bone ? r.set.find((b) => b.id === bone)!.parts.map((p) => p.id) : r.set.map((b) => b.id)) : [...new Set(r.labels.filter((l) => open >= l.from && open <= l.to).flatMap((l) => [...r.layers.slice(open).map((x) => x.id), ...r.under, ...r.bones].find((id) => nameOf(r, id) === l.text) ?? []))];
