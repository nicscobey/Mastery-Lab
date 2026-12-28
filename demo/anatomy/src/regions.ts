// The dissection table's regions. The table, its cards and its practice are
// the same for all of them: a region is its layers, from the outside in, and
// what each muscle does and where it attaches. A new one (the upper arm, the
// forearm, the thigh) is one more entry here and one more model file.
// `mm`: positions are in the body's own millimeters, as in regions.mjs.

/** How a layer comes away: a fold that travels along a path, then stays open `open` degrees. */
export type Fold =
  | { kind: "round"; /** Degrees from the front: the free edge, and where it stays joined. */ from: number; to: number; /** How far forward the line it goes round is. */ middle: number; r: number; open: number; bend: number }
  | { kind: "flat"; from: [number, number, number]; to: [number, number, number]; /** From the join to the free edge, and out of the body. */ along: [number, number, number]; out: [number, number, number]; open: number; bend: number };
/** What the body does when a muscle shortens: turns about a point (degrees), a little more at each height from `low` to `high`; and the belly drawn in. */
export type Motion = { turns: { axis: [number, number, number]; at: [number, number, number]; low: number; high: number; by: number; /** Bones, and places on them, turn as one piece or not at all, whatever their height. */ whole?: string[]; none?: string[] }[]; squeeze?: number; /** Rests bent, and the muscle straightens it. */ undo?: boolean; /** Turns the table this far meanwhile (degrees), when the movement shows best from the side. */ from?: number };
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
export type Check = { ask: string; choices: [string, string, string]; right: string; clue: string };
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
  /** What the parts under the layers, and the bones, are called when pointed at. */
  called: Record<string, string>;
  /** How far round it the view goes (radians). */
  around: number;
  /** Whether other parts of the body can stand in front of it, and are cleared away. */
  clear: boolean;
  /** How far round its middle the region reaches, mm: nothing else of the body is drawn in front of that. */
  wide: number;
  /** And how far up and down from its middle, mm. */
  long: number;
  /** Some of the places are on the back. */
  back?: boolean;
  layers: Layer[]; muscles: Muscle[];
  /** The places a muscle can attach, as clicked in practice. */
  places: { id: string; name: string }[];
  /** Said when all the layers are open. */
  bottom: string;
  note: string;
};

const WAIST: Motion["turns"][number] = { axis: [1, 0, 0], at: [0, 1000, 60], low: 930, high: 1110, by: 0 };
export const ABS: Region = {
  id: "abs", name: "The abs", file: "abs",
  hello: "Here are the abs. Take the gold handle and peel back the skin. The other side stays whole, so you can compare.",
  scale: 0.48 / 480, center: [0, 1000, 120], on: { at: [0, 1000, 120], tilt: 0 },
  around: 0.8, clear: false, wide: 170, long: 230, under: ["smallintestine", "largeintestine", "liver", "stomach"],
  whole: ["at linea"],
  bones: ["ribs", "cartilage", "sternum", "spine", "disks", "pelvis", "sacrum"],
  called: { ribs: "Ribs", cartilage: "Rib cartilage", sternum: "Sternum", spine: "Spine", disks: "Disks of the spine", pelvis: "Hip bone", sacrum: "Sacrum", smallintestine: "Small intestine", largeintestine: "Large intestine", liver: "Liver", stomach: "Stomach" },
  layers: [
    { id: "skin", name: "Skin and fat", part: "skin left", fold: { kind: "round", from: 0, to: 86, middle: 90, r: 138, open: 42, bend: 17 }, grip: [3, 1010, 216], says: "That’s the skin, with the yellow fat under it. Now you can see the first muscle." },
    { id: "eo", name: "External oblique", part: "eo left", muscle: "eo", fold: { kind: "round", from: 0, to: 82, middle: 90, r: 128, open: 36, bend: 13 }, grip: [4, 1010, 208], says: "Off comes the external oblique. In front it’s a flat white tendon, and it covers the “six-pack” like a sleeve.", check: { ask: "The rectus abdominis runs straight up and down. What happens when it shortens?", choices: ["The trunk bends forward", "The trunk turns to the side", "The back arches"], right: "Right! It pulls the ribs and the hips closer in front, as in a sit-up.", clue: "It pulls its two ends closer: the ribs and the pubis." } },
    { id: "ra", name: "Rectus abdominis", part: "ra left", muscle: "ra", fold: { kind: "flat", from: [70, 1000, 196], to: [5, 1000, 203], along: [1, 0, 0], out: [0, 0, 1], open: 166, bend: 15 }, grip: [62, 1010, 200], says: "The “six-pack” is one long strap, crossed by bands of tendon. It turns over toward the middle." },
    { id: "io", name: "Internal oblique", part: "io left", muscle: "io", fold: { kind: "round", from: 36, to: 79, middle: 90, r: 120, open: 32, bend: 10 }, grip: [76, 1000, 190], says: "Its fibers ran up and in, across the ones above it. One layer to go.", check: { ask: "The last muscle’s fibers run straight across, like a belt. What does it do?", choices: ["Pulls the belly in", "Bends the trunk forward", "Turns the trunk"], right: "Right! Like tightening a belt, it squeezes what’s inside.", clue: "Think of what happens when you tighten a belt." } },
    { id: "ta", name: "Transversus abdominis", part: "ta left", muscle: "ta", fold: { kind: "round", from: 0, to: 76, middle: 90, r: 115, open: 28, bend: 8 }, grip: [4, 985, 196], says: "That was the deepest one. Behind it are the stomach, the liver and the intestines." },
  ],
  muscles: [
    {
      near: 15, id: "eo", name: "External oblique", also: ["oblique externus", "external abdominal oblique", "obliquus externus"],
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
  labels: [
    { text: "Skin", at: [70, 1040, 196], from: 0, to: 0 },
    { text: "External oblique", at: [118, 1010, 142], from: 1, to: 1 },
    { text: "Tendon of the external oblique", at: [50, 940, 214], from: 1, to: 1 },
    { text: "Rectus abdominis", at: [36, 1030, 206], from: 2, to: 2 },
    { text: "Internal oblique", at: [108, 985, 152], from: 2, to: 3 },
    { text: "Transversus abdominis", at: [104, 1000, 150], from: 4, to: 4 },
    { text: "Ribs", at: [108, 1112, 146], from: 2, to: 5 },
    { text: "Hip bone", at: [122, 905, 132], from: 2, to: 5 },
    { text: "Linea alba", at: [1, 1075, 206], from: 2, to: 4 },
    { text: "Liver", at: [10, 1120, 180], from: 5, to: 5 },
    { text: "Stomach", at: [55, 1095, 170], from: 5, to: 5 },
    { text: "Large intestine", at: [60, 1050, 180], from: 5, to: 5 },
    { text: "Small intestine", at: [40, 960, 190], from: 5, to: 5 },
  ],
  note: "The external oblique, bones and organs come from BodyParts3D. It has no rectus abdominis, internal oblique or transversus abdominis, so those three were drawn for this demo to fit the same body.",
};

const SCAPULA = ["scapula", "clavicle", "at rim", "at coracoid", "at above socket", "at below socket"], HUMERUS = ["humerus", "at tuberosity", "at inner humerus", "at front humerus", "at back humerus"], FORE = ["radius", "ulna", "at radius", "at ulna", "at olecranon"];
const ELBOW: Motion["turns"][number] = { axis: [1, 0, 0], at: [6, -134, -10], low: -112, high: -158, by: 0, whole: FORE, none: [...SCAPULA, ...HUMERUS] };
const SHOULDER: Motion["turns"][number] = { axis: [0, 0, 1], at: [-22, 146, 4], low: 158, high: 112, by: 0, whole: [...HUMERUS, ...FORE], none: SCAPULA };
const NONE = { ...ELBOW, by: 0 };
export const ARM: Region = {
  id: "arm", name: "The upper arm", file: "arm", scale: 0.95 / 1000, center: [0, 0, 0], on: { at: [192, 1165, 74], tilt: 0.187 },
  hello: "This is the left upper arm. Take the gold handle and peel back the skin.",
  around: 1.2, clear: true, wide: 70, long: 150, under: ["artery", "vein"], whole: [],
  bones: ["humerus", "scapula", "clavicle", "radius", "ulna"],
  called: { humerus: "Humerus", scapula: "Scapula", clavicle: "Clavicle", radius: "Radius", ulna: "Ulna", artery: "Brachial artery", vein: "Brachial vein" },
  back: true,
  layers: [
    { id: "skin", name: "Skin and fat", part: "skin", fold: { kind: "round", from: -62, to: 128, middle: 0, r: 48, open: 44, bend: 12 }, grip: [-30, 0, 20], says: "That’s the skin and the fat under it. The deltoid caps the shoulder, and the biceps runs down the front." },
    { id: "deltoid", name: "Deltoid", part: "deltoid", muscle: "deltoid", fold: { kind: "flat", from: [30, 22, 10], to: [30, 128, 10], along: [0, -1, 0], out: [0.75, 0, 0.66], open: 104, bend: 30 }, grip: [22, 30, 12], says: "The deltoid folds up toward the shoulder it hangs from. Now both heads of the biceps show at the top.", check: { ask: "Look at both ends of the biceps. Which two joints does it cross?", choices: ["Shoulder and elbow", "Elbow and wrist", "Shoulder and wrist"], right: "Right! It starts on the scapula and ends on the radius, so it crosses both.", clue: "It starts up on the scapula, and ends just below the bend of the arm." } },
    { id: "biceps", name: "Biceps brachii", part: "biceps", muscle: "biceps", fold: { kind: "flat", from: [24, 0, 22], to: [-16, 0, 22], along: [1, 0, 0], out: [0, 0, 1], open: 165, bend: 10 }, grip: [12, 20, 36], says: "The biceps turns over toward the body. Look what it was hiding: the brachialis, lying right on the bone." },
    { id: "cb", name: "Coracobrachialis", part: "cb", muscle: "cb", fold: { kind: "flat", from: [4, 0, 14], to: [-28, 0, 14], along: [1, 0, 0], out: [0, 0, 1], open: 150, bend: 6 }, grip: [-20, 90, 20], says: "A small one, high on the inside of the arm. It shares its starting point with the biceps." },
    { id: "brachialis", name: "Brachialis", part: "brachialis", muscle: "brachialis", fold: { kind: "flat", from: [-24, 0, 6], to: [22, 0, 4], along: [-1, 0, 0], out: [0, 0, 1], open: 150, bend: 9 }, grip: [0, -60, 16], says: "That’s the front of the arm done. Next we turn the body over, for the one muscle on the back.", check: { ask: "The biceps and the brachialis bend the elbow. What does the muscle on the back do?", choices: ["Straightens the elbow", "Bends the elbow too", "Turns the palm up"], right: "Right! Muscles only pull, so they work in pairs, one on each side.", clue: "Muscles only pull. Something has to undo the bend." } },
    { id: "skin back", name: "Skin of the back of the arm", part: "skin back", turn: 180, fold: { kind: "round", from: 138, to: 232, middle: 0, r: 46, open: 82, bend: 10 }, grip: [30, -10, -36], says: "There’s the triceps, all the way down to the elbow." },
    { id: "triceps", name: "Triceps brachii", part: "triceps", muscle: "triceps", turn: 180, fold: { kind: "flat", from: [-34, 0, -20], to: [22, 0, -14], along: [-1, 0, 0], out: [0, 0, -1], open: 150, bend: 11 }, grip: [-6, 0, -46], says: "Three heads, one tendon, down to the point of the elbow. That’s every muscle of the upper arm." },
  ],
  muscles: [
    {
      id: "deltoid", name: "Deltoid", also: ["deltoideus", "delt", "delts", "deltoids"],
      fibers: "Its fibers fan out from one point on the arm to the whole rim of the shoulder.",
      action: "Lifts the arm out to the side.",
      originSays: "Clavicle, acromion and spine of the scapula", insertionSays: "Deltoid tuberosity of the humerus",
      origin: ["at rim"], insertion: ["at tuberosity"],
      motion: { turns: [{ ...SHOULDER, by: 62 }, NONE] },
    },
    {
      id: "biceps", name: "Biceps brachii", also: ["biceps", "bicep", "bicep brachii"],
      fibers: "Two heads that join into one belly. It crosses the shoulder and the elbow.",
      action: "Bends the elbow and turns the palm up.",
      originSays: "Coracoid process (short head), and just above the shoulder socket (long head)", insertionSays: "Radial tuberosity",
      origin: ["at coracoid", "at above socket"], insertion: ["at radius"],
      motion: { turns: [{ ...ELBOW, by: -88 }, NONE], from: -50 },
    },
    {
      id: "cb", name: "Coracobrachialis", also: ["coraco brachialis"],
      fibers: "A short strap on the inside of the arm, near the armpit.",
      action: "Swings the arm forward and in toward the body.",
      originSays: "Coracoid process", insertionSays: "Inner side of the humerus, halfway down",
      origin: ["at coracoid"], insertion: ["at inner humerus"],
      motion: { turns: [{ ...SHOULDER, axis: [1, 0, 0], by: -34 }, { ...SHOULDER, by: -16 }], from: -38 },
    },
    {
      id: "brachialis", name: "Brachialis", also: [],
      fibers: "Broad and flat, under the biceps. It crosses only the elbow.",
      action: "Bends the elbow, whichever way the palm faces.",
      originSays: "Front of the lower half of the humerus", insertionSays: "Front of the ulna, just below the elbow (coronoid process and ulnar tuberosity)",
      origin: ["at front humerus"], insertion: ["at ulna"],
      motion: { turns: [{ ...ELBOW, by: -88 }, NONE], from: -50 },
    },
    {
      id: "triceps", name: "Triceps brachii", also: ["triceps", "tricep", "tricep brachii"],
      fibers: "Three heads down the back of the arm that end in one flat tendon.",
      action: "Straightens the elbow. It works against the biceps.",
      originSays: "Just below the shoulder socket (long head), and the back of the humerus (the other two)", insertionSays: "Olecranon of the ulna, the point of the elbow",
      origin: ["at below socket", "at back humerus"], insertion: ["at olecranon"],
      motion: { turns: [{ ...ELBOW, by: -88 }, NONE], from: 62, undo: true },
    },
  ],
  places: [
    { id: "at rim", name: "Clavicle, acromion and spine of the scapula" },
    { id: "at coracoid", name: "Coracoid process" },
    { id: "at above socket", name: "Above the shoulder socket" },
    { id: "at below socket", name: "Below the shoulder socket" },
    { id: "at tuberosity", name: "Deltoid tuberosity" },
    { id: "at inner humerus", name: "Inner side of the humerus" },
    { id: "at front humerus", name: "Front of the humerus" },
    { id: "at back humerus", name: "Back of the humerus" },
    { id: "at radius", name: "Radial tuberosity" },
    { id: "at ulna", name: "Front of the ulna" },
    { id: "at olecranon", name: "Olecranon" },
  ],
  labels: [
    { text: "Skin", at: [30, 0, 34], from: 0, to: 0 },
    { text: "Deltoid", at: [34, 90, 24], from: 1, to: 1 },
    { text: "Biceps brachii", at: [2, 10, 36], from: 1, to: 2 },
    { text: "Coracobrachialis", at: [-20, 90, 22], from: 3, to: 3 },
    { text: "Brachialis", at: [18, -50, 12], from: 1, to: 4 },
    { text: "Humerus", at: [6, 60, 12], from: 3, to: 5 },
    { text: "Brachial artery", at: [-18, -60, 12], from: 1, to: 5 },
    { text: "Triceps brachii", at: [0, 10, -46], from: 6, to: 6 },
    { text: "Humerus", at: [0, 0, -14], from: 7, to: 7 },
    { text: "Olecranon", at: [8, -122, -26], from: 6, to: 7 },
  ],
  bottom: "Front and back are both open. The red and blue lines are the brachial artery and vein.",
  note: "Every muscle, bone and vessel comes from BodyParts3D. The chest and back muscles that also reach the arm are left out.",
};

const LOWER = ["ulna"], RADIUS = ["radius", "at styloid", "at mid radius"], PALM = ["hand", "at second front", "at second back", "at pisiform", "at fifth"], KNUCKLE = ["fingers"], TIPS = ["tips", "at finger fronts", "at finger backs"], UPPER = ["humerus", "at medial", "at lateral", "at ridge"];
type Turn = Motion["turns"][number];
const WRIST: Turn = { axis: [1, 0, 0], at: [0, -124, 1], low: -108, high: -138, by: 0, whole: [...PALM, ...KNUCKLE, ...TIPS], none: [...UPPER, ...LOWER, ...RADIUS] };
const TILT: Turn = { ...WRIST, axis: [0, 0, 1] };
const FINGERTIPS: Turn = { axis: [1, 0, 0], at: [-10, -240, 10], low: -232, high: -248, by: 0, whole: TIPS, none: [...UPPER, ...LOWER, ...RADIUS, ...PALM, ...KNUCKLE] };
const FINGERS: Turn = { axis: [1, 0, 0], at: [-10, -205, 0], low: -196, high: -214, by: 0, whole: [...KNUCKLE, ...TIPS], none: [...UPPER, ...LOWER, ...RADIUS, ...PALM] };
const BEND: Turn = { axis: [1, 0, 0], at: [2, 126, 0], low: 146, high: 106, by: 0, whole: [...LOWER, ...RADIUS, ...PALM, ...KNUCKLE, ...TIPS], none: UPPER };
/** The radius turns round the ulna, and the hand goes with it. */
const PRONATE: Turn = { axis: [0.118, 0.993, 0.017], at: [12, 110, 4], low: 92, high: 14, by: 0, whole: [...RADIUS, ...PALM, ...KNUCKLE, ...TIPS], none: [...UPPER, ...LOWER] };
export const FOREARM: Region = {
  id: "forearm", name: "The forearm", file: "forearm", scale: 0.95 / 1000, center: [0, 0, 0], on: { at: [235, 925, 92], tilt: 0.1776, pitch: 0.2154 },
  hello: "This is the left forearm, palm up. Take the gold handle and peel back the skin.",
  around: 1.2, clear: true, wide: 60, long: 125, under: ["deep front", "deep back", "artery"], whole: [],
  bones: ["humerus", "radius", "ulna", "hand", "fingers", "tips"],
  called: { humerus: "Humerus", radius: "Radius", ulna: "Ulna", hand: "Wrist and palm bones", fingers: "Finger bones", tips: "Finger bones", "deep front": "Deep flexors", "deep back": "Deep extensors", artery: "Radial and ulnar arteries" },
  back: true,
  layers: [
    { id: "skin", name: "Skin and fat", part: "skin", fold: { kind: "round", from: -100, to: 88, middle: 0, r: 42, open: 40, bend: 11 }, grip: [-34, 0, 22], says: "Lots of long, thin muscles. Most start at the elbow and end in the hand." },
    { id: "br", name: "Brachioradialis", part: "br", muscle: "br", fold: { kind: "flat", from: [10, 0, 14], to: [42, 0, 10], along: [-1, 0, 0], out: [0, 0, 1], open: 145, bend: 8 }, grip: [16, 40, 30], says: "That one runs down the thumb side. It ends just before the wrist." },
    { id: "fcu", name: "Flexor carpi ulnaris", part: "fcu", full: "fcu all", muscle: "fcu", fold: { kind: "flat", from: [-10, 0, 4], to: [-41, 0, 4], along: [1, 0, 0], out: [0, 0, 1], open: 160, bend: 7 }, grip: [-32, -10, 14], says: "Flexor means it bends, carpi means wrist, and ulnaris means it’s on the ulna’s side. The name tells you its job." },
    { id: "fcr", name: "Flexor carpi radialis", part: "fcr", full: "fcr all", muscle: "fcr", fold: { kind: "flat", from: [6, 0, 20], to: [-25, 0, 20], along: [1, 0, 0], out: [0, 0, 1], open: 146, bend: 7 }, grip: [-6, 10, 31], says: "The same job, on the radius side." },
    { id: "pt", name: "Pronator teres", part: "pt", muscle: "pt", fold: { kind: "flat", from: [26, 60, 14], to: [-20, 60, 14], along: [1, 0, 0], out: [0, 0, 1], open: 122, bend: 7 }, grip: [14, 50, 24], says: "A short one that crosses the forearm at a slant, so it can turn the palm down." },
    { id: "fds", name: "Flexor digitorum superficialis", part: "fds", full: "fds all", muscle: "fds", fold: { kind: "flat", from: [20, 0, 8], to: [-28, 0, 8], along: [1, 0, 0], out: [0, 0, 1], open: 98, bend: 8 }, grip: [0, -20, 23], says: "That’s the big finger muscle. Under it are the deep ones. Next we turn the body over.", check: { ask: "This muscle is in the forearm. How can it bend the fingers?", choices: ["Long tendons reach the fingers", "It pushes on the hand", "It pulls on the skin"], right: "Right! Its tendons run through the wrist and out to the four fingers.", clue: "Make a fist and look at the inside of your wrist. What moves?" } },
    { id: "skin back", name: "Skin of the back of the forearm", part: "skin back", turn: 180, fold: { kind: "round", from: 92, to: 228, middle: 0, r: 42, open: 84, bend: 10 }, grip: [36, 0, -18], says: "The muscles on this side start at the outer side of the elbow." },
    { id: "ecr", name: "Extensor carpi radialis", part: "ecr", full: "ecr all", muscle: "ecr", turn: 180, fold: { kind: "flat", from: [10, 0, -14], to: [41, 0, -8], along: [-1, 0, 0], out: [0, 0, -1], open: 146, bend: 7 }, grip: [22, 30, -22], says: "Those are two muscles side by side, a long one and a short one, with the same job." },
    { id: "ed", name: "Extensor digitorum", part: "ed", full: "ed all", muscle: "ed", turn: 180, fold: { kind: "flat", from: [-14, 0, -20], to: [24, 0, -20], along: [-1, 0, 0], out: [0, 0, -1], open: 118, bend: 7 }, grip: [8, 0, -32], says: "One belly, four tendons: one for each finger. You can see them move on the back of your own hand." , check: { ask: "The muscles on the front bend the wrist and fingers. What do the ones on the back do?", choices: ["Straighten them", "Bend them too", "Nothing: they rest"], right: "Right! The two sides work against each other, like the biceps and the triceps.", clue: "Muscles only pull. What would undo a fist?" } },
    { id: "ecu", name: "Extensor carpi ulnaris", part: "ecu", full: "ecu all", muscle: "ecu", turn: 180, fold: { kind: "flat", from: [14, 0, -16], to: [-21, 0, -14], along: [1, 0, 0], out: [0, 0, -1], open: 140, bend: 7 }, grip: [-6, 0, -23], says: "That’s the last one here. What’s left are the deep muscles, mostly for the thumb." },
  ],
  muscles: [
    { id: "br", name: "Brachioradialis", also: ["brachio radialis"], fibers: "A long muscle down the thumb side of the forearm.", action: "Bends the elbow, best with the thumb up.", originSays: "Ridge above the lateral epicondyle of the humerus", insertionSays: "Lower end of the radius, on the thumb side (styloid process)", origin: ["at ridge"], insertion: ["at styloid"], motion: { turns: [{ ...BEND, by: -80 }, { ...BEND, by: 0 }], from: -50 } },
    { id: "fcu", name: "Flexor carpi ulnaris", also: ["fcu"], fibers: "It runs down the little-finger side.", action: "Bends the wrist and tilts it toward the little finger.", originSays: "Medial epicondyle of the humerus, and the back of the ulna", insertionSays: "Pisiform, and on to the hamate and the 5th metacarpal", origin: ["at medial"], insertion: ["at pisiform"], motion: { turns: [{ ...WRIST, by: -42 }, { ...TILT, by: -20 }], from: -35 } },
    { id: "fcr", name: "Flexor carpi radialis", also: ["fcr"], fibers: "It slants from the inner elbow toward the thumb side of the wrist.", action: "Bends the wrist and tilts it toward the thumb.", originSays: "Medial epicondyle of the humerus", insertionSays: "Bases of the 2nd and 3rd metacarpals, on the palm side", origin: ["at medial"], insertion: ["at second front"], motion: { turns: [{ ...WRIST, by: -42 }, { ...TILT, by: 14 }], from: -35 } },
    { id: "pt", name: "Pronator teres", also: ["pronator"], fibers: "Short, and slanted across the top of the forearm.", action: "Turns the palm down, and helps bend the elbow.", originSays: "Medial epicondyle of the humerus, and the coronoid process of the ulna", insertionSays: "Outer side of the radius, halfway down", origin: ["at medial"], insertion: ["at mid radius"], motion: { turns: [{ ...PRONATE, by: -120 }, { ...PRONATE, by: 0 }] } },
    { id: "fds", name: "Flexor digitorum superficialis", also: ["fds", "flexor digitorum"], fibers: "A wide muscle that splits into four tendons.", action: "Bends the four fingers at their middle joints.", originSays: "Medial epicondyle of the humerus, the coronoid process of the ulna, and the radius", insertionSays: "Middle bones (phalanges) of the four fingers", origin: ["at medial"], insertion: ["at finger fronts"], motion: { turns: [{ ...FINGERTIPS, by: -62 }, { ...FINGERS, by: -45 }], from: -45 } },
    { id: "ecr", name: "Extensor carpi radialis", also: ["ecr", "extensor carpi radialis longus", "extensor carpi radialis brevis"], fibers: "Two muscles, longus and brevis, side by side.", action: "Bends the wrist back and tilts it toward the thumb.", originSays: "Ridge above the lateral epicondyle (longus), and the lateral epicondyle (brevis)", insertionSays: "Bases of the 2nd (longus) and 3rd (brevis) metacarpals, on the back", origin: ["at lateral"], insertion: ["at second back"], motion: { turns: [{ ...WRIST, by: 42 }, { ...TILT, by: 12 }], from: 40 } },
    { id: "ed", name: "Extensor digitorum", also: ["ed", "extensor digitorum communis"], fibers: "One belly with four tendons, one for each finger.", action: "Straightens the four fingers, and helps bend the wrist back.", originSays: "Lateral epicondyle of the humerus", insertionSays: "Middle and end bones (phalanges) of the four fingers, on the back", origin: ["at lateral"], insertion: ["at finger backs"], motion: { turns: [{ ...FINGERTIPS, by: -58 }, { ...FINGERS, by: -55 }], from: 50, undo: true } },
    { id: "ecu", name: "Extensor carpi ulnaris", also: ["ecu"], fibers: "It runs down the back, on the little-finger side.", action: "Bends the wrist back and tilts it toward the little finger.", originSays: "Lateral epicondyle of the humerus, and the back of the ulna", insertionSays: "Base of the 5th metacarpal", origin: ["at lateral"], insertion: ["at fifth"], motion: { turns: [{ ...WRIST, by: 42 }, { ...TILT, by: -18 }], from: 40 } },
  ],
  places: [
    { id: "at medial", name: "Medial epicondyle" }, { id: "at lateral", name: "Lateral epicondyle" }, { id: "at ridge", name: "Ridge above the lateral epicondyle" },
    { id: "at styloid", name: "Lower end of the radius" }, { id: "at mid radius", name: "Middle of the radius" }, { id: "at second front", name: "2nd metacarpal, palm side" }, { id: "at second back", name: "2nd and 3rd metacarpals, back" },
    { id: "at pisiform", name: "Pisiform" }, { id: "at fifth", name: "5th metacarpal" }, { id: "at finger fronts", name: "Finger bones, palm side" }, { id: "at finger backs", name: "Finger bones, back" },
  ],
  labels: [
    { text: "Skin", at: [20, 0, 36], from: 0, to: 0 },
    { text: "Brachioradialis", at: [28, 60, 30], from: 1, to: 1 },
    { text: "Flexor carpi ulnaris", at: [-38, 20, 10], from: 1, to: 1 },
    { text: "Flexor carpi radialis", at: [-8, 20, 30], from: 1, to: 2 },
    { text: "Flexor carpi radialis", at: [-8, 20, 30], from: 3, to: 3 },
    { text: "Pronator teres", at: [10, 60, 25], from: 2, to: 4 },
    { text: "Flexor digitorum superficialis", at: [-10, -40, 20], from: 1, to: 5 },
    { text: "Radius", at: [16, -60, 0], from: 6, to: 6 },
    { text: "Deep flexors", at: [-8, 0, 16], from: 6, to: 6 },
    { text: "Radial and ulnar arteries", at: [-19, -20, 10], from: 6, to: 6 },
    { text: "Extensor carpi radialis", at: [24, 40, -21], from: 7, to: 7 },
    { text: "Extensor digitorum", at: [8, 10, -32], from: 7, to: 8 },
    { text: "Extensor carpi ulnaris", at: [-12, -20, -21], from: 7, to: 9 },
    { text: "Ulna", at: [-16, -80, -7], from: 10, to: 10 },
    { text: "Deep extensors", at: [4, -50, -17], from: 9, to: 10 },
  ],
  bottom: "Front and back are both open. What’s left are the deep muscles, the bones and two arteries.",
  note: "Every muscle, bone and artery comes from BodyParts3D. Left out: the palmaris longus (a thin muscle that some people don’t have) and the small extensor of the little finger. The deep muscles are shown together, without their own names.",
};
/** What a part is called when it's pointed at. */
export const nameOf = (r: Region, id: string) => r.layers.find((l) => l.id === id)?.name ?? r.places.find((p) => p.id === id)?.name ?? r.called[id] ?? null;
/** What Tab goes through: the parts with a name in sight now. */
export const inSight = (r: Region, open: number) => [...new Set(r.labels.filter((l) => open >= l.from && open <= l.to).flatMap((l) => [...r.layers.slice(open).map((x) => x.id), ...r.under, ...r.bones].find((id) => nameOf(r, id) === l.text) ?? []))];
export const REGIONS = [ABS, ARM, FOREARM];
