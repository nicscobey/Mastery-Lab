// The dissection table's regions. The table, its cards and its practice are
// the same for all of them: a region is its layers, from the outside in, and
// what each muscle does and where it attaches. A new one (the upper arm, the
// forearm, the thigh) is one more entry here and one more model file.
// `mm`: positions are in the body's own millimeters, as in regions.mjs.

/** How a layer comes away: a fold that travels along a path, then stays open `open` degrees. */
export type Fold =
  | { kind: "round"; /** Degrees from the front: the free edge, and where it stays joined. */ from: number; to: number; middle: number; r: number; open: number; bend: number }
  | { kind: "flat"; from: [number, number, number]; to: [number, number, number]; /** From the join to the free edge, and out of the body. */ along: [number, number, number]; out: [number, number, number]; open: number; bend: number };
/** What the body does when a muscle shortens: turns about a point (degrees), a little more at each height from `low` to `high`; and the belly drawn in. */
export type Motion = { turns: { axis: [number, number, number]; at: [number, number, number]; low: number; high: number; by: number }[]; squeeze?: number; /** Turns the table this far meanwhile (degrees), when the movement shows best from the side. */ from?: number };
export type Muscle = {
  id: string; name: string; also: string[];
  /** One plain line: which way its fibers run, and how to remember it. */
  fibers: string;
  action: string; originSays: string; insertionSays: string;
  origin: string[]; insertion: string[];
  motion: Motion;
};
export type Layer = { id: string; name: string; part: string; muscle?: string; fold: Fold; /** Where the hand takes hold, mm. */ grip: [number, number, number]; /** Said when it comes away. */ says: string };
export type Region = {
  id: string; name: string; file: string;
  scale: number; center: [number, number, number];
  /** What stays on the table under the layers. */
  under: string[];
  /** The other side, left as it was. */
  whole: string[];
  bones: string[];
  layers: Layer[]; muscles: Muscle[];
  /** The places a muscle can attach, as clicked in practice. */
  places: { id: string; name: string }[];
  /** Said when all the layers are open. */
  bottom: string;
  note: string;
};

const WAIST: Motion["turns"][number] = { axis: [1, 0, 0], at: [0, 1000, 60], low: 930, high: 1110, by: 0 };
export const ABS: Region = {
  id: "abs", name: "The abs", file: "abs", scale: 0.48 / 480, center: [0, 1000, 120],
  under: ["smallintestine", "largeintestine", "liver", "stomach"],
  whole: ["skin right", "eo right", "ta right", "at linea"],
  bones: ["ribs", "cartilage", "sternum", "spine", "disks", "pelvis", "sacrum"],
  layers: [
    { id: "skin", name: "Skin and fat", part: "skin left", fold: { kind: "round", from: 0, to: 104, middle: 90, r: 138, open: 168, bend: 17 }, grip: [3, 1010, 216], says: "That’s the skin, with the yellow fat under it. Now you can see the first muscle." },
    { id: "eo", name: "External oblique", part: "eo left", muscle: "eo", fold: { kind: "round", from: 0, to: 97, middle: 90, r: 128, open: 142, bend: 13 }, grip: [4, 1010, 208], says: "Off comes the external oblique. In front it’s a flat white tendon, and it covers the “six-pack” like a sleeve." },
    { id: "ra", name: "Rectus abdominis", part: "ra left", muscle: "ra", fold: { kind: "flat", from: [70, 1000, 196], to: [5, 1000, 203], along: [1, 0, 0], out: [0, 0, 1], open: 166, bend: 15 }, grip: [62, 1010, 200], says: "The “six-pack” is one long strap, crossed by bands of tendon. It turns over toward the middle." },
    { id: "io", name: "Internal oblique", part: "io left", muscle: "io", fold: { kind: "round", from: 36, to: 97, middle: 90, r: 120, open: 129, bend: 10 }, grip: [76, 1000, 190], says: "Its fibers ran up and in, across the ones above it. One layer to go." },
    { id: "ta", name: "Transversus abdominis", part: "ta left", muscle: "ta", fold: { kind: "round", from: 0, to: 97, middle: 90, r: 115, open: 116, bend: 8 }, grip: [4, 985, 196], says: "That was the deepest one. Behind it are the stomach, the liver and the intestines." },
  ],
  muscles: [
    {
      id: "eo", name: "External oblique", also: ["oblique externus", "external abdominal oblique", "obliquus externus"],
      fibers: "Its fibers run down and in, like your fingers in your front pockets.",
      action: "Bends the trunk to its own side and turns it to the other side. Both together bend it forward.",
      originSays: "Outside of ribs 5 to 12", insertionSays: "Linea alba, pubic tubercle and the front of the iliac crest",
      origin: ["at ribs", "at low ribs"], insertion: ["at linea", "at pubis", "at crest"],
      motion: { turns: [{ ...WAIST, axis: [0, 1, 0], by: -24 }, { ...WAIST, axis: [0, 0, 1], by: -13 }] },
    },
    {
      id: "ra", name: "Rectus abdominis", also: ["abs", "rectus"],
      fibers: "Its fibers run straight up and down. Rectus means straight.",
      action: "Bends the trunk forward, as in a sit-up.",
      originSays: "Pubic crest and pubic symphysis", insertionSays: "Cartilage of ribs 5 to 7, and the xiphoid process",
      origin: ["at pubis"], insertion: ["at cartilage"],
      motion: { turns: [{ ...WAIST, by: 34 }, { ...WAIST, axis: [0, 1, 0], by: 0 }], from: -52 },
    },
    {
      id: "io", name: "Internal oblique", also: ["oblique internus", "internal abdominal oblique", "obliquus internus"],
      fibers: "Its fibers run up and in, crossing the external oblique’s like an X.",
      action: "Bends the trunk to its own side and turns it to that same side.",
      originSays: "Iliac crest and thoracolumbar fascia", insertionSays: "Ribs 10 to 12 and the linea alba",
      origin: ["at crest", "at fascia"], insertion: ["at low ribs", "at linea"],
      motion: { turns: [{ ...WAIST, axis: [0, 1, 0], by: 24 }, { ...WAIST, axis: [0, 0, 1], by: -13 }] },
    },
    {
      id: "ta", name: "Transversus abdominis", also: ["transverse abdominis", "transverse abdominal", "transversus", "tva"],
      fibers: "Its fibers run straight across, like a wide belt.",
      action: "Pulls the belly in and squeezes what’s inside, as in a hard breath out.",
      originSays: "Inside of cartilages 7 to 12, iliac crest and thoracolumbar fascia", insertionSays: "Linea alba and pubic crest",
      origin: ["at low ribs", "at crest", "at fascia"], insertion: ["at linea", "at pubis"],
      motion: { turns: [{ ...WAIST, by: 0 }, { ...WAIST, by: 0 }], squeeze: 1, from: -52 },
    },
  ],
  places: [
    { id: "at cartilage", name: "Cartilage of ribs 5 to 7" },
    { id: "at ribs", name: "Ribs 5 to 9" },
    { id: "at low ribs", name: "Ribs 10 to 12" },
    { id: "at linea", name: "Linea alba" },
    { id: "at fascia", name: "Thoracolumbar fascia" },
    { id: "at crest", name: "Iliac crest" },
    { id: "at pubis", name: "Pubic crest" },
  ],
  bottom: "All five layers are open. The other side is still whole, so you can compare.",
  note: "The external oblique, bones and organs come from BodyParts3D. It has no rectus abdominis, internal oblique or transversus abdominis, so those three were drawn for this demo to fit the same body.",
};
