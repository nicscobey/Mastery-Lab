import { PLACED } from "../placed";
import { laid, type Motion, type Region } from "../region";

const SCAPULA = ["scapula", "clavicle", "at rim", "at coracoid", "at above socket", "at below socket"], HUMERUS = ["humerus", "at tuberosity", "at inner humerus", "at front humerus", "at back humerus"], FORE = ["radius", "ulna", "at radius", "at ulna", "at olecranon"];
const ELBOW: Motion["turns"][number] = { axis: [1, 0, 0], at: [6, -134, -10], low: -112, high: -158, by: 0, whole: FORE, none: [...SCAPULA, ...HUMERUS] };
const SHOULDER: Motion["turns"][number] = { axis: [0, 0, 1], at: [-22, 146, 4], low: 158, high: 112, by: 0, whole: [...HUMERUS, ...FORE], none: SCAPULA };
const NONE = { ...ELBOW, by: 0 };
export const ARM: Region = {
  id: "arm", name: "The upper arm", file: "arm", tag: 50, scale: 0.95 / 1000, center: [0, 0, 0], on: laid(PLACED.male.arm),
  hello: "This is the left upper arm. Take the gold handle and peel back the skin.",
  onArm: true, clear: true, wide: 70, long: 150, under: ["artery", "vein"], whole: [],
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
      motion: { turns: [{ ...ELBOW, by: -88 }, NONE] },
    },
    {
      id: "cb", name: "Coracobrachialis", also: ["coraco brachialis"],
      fibers: "A short strap on the inside of the arm, near the armpit.",
      action: "Swings the arm forward and in toward the body.",
      originSays: "Coracoid process", insertionSays: "Inner side of the humerus, halfway down",
      origin: ["at coracoid"], insertion: ["at inner humerus"],
      motion: { turns: [{ ...SHOULDER, axis: [1, 0, 0], by: -34 }, { ...SHOULDER, by: -16 }] },
    },
    {
      id: "brachialis", name: "Brachialis", also: [],
      fibers: "Broad and flat, under the biceps. It crosses only the elbow.",
      action: "Bends the elbow, whichever way the palm faces.",
      originSays: "Front of the lower half of the humerus", insertionSays: "Front of the ulna, just below the elbow (coronoid process and ulnar tuberosity)",
      origin: ["at front humerus"], insertion: ["at ulna"],
      motion: { turns: [{ ...ELBOW, by: -88 }, NONE] },
    },
    {
      id: "triceps", name: "Triceps brachii", also: ["triceps", "tricep", "tricep brachii"],
      fibers: "Three heads down the back of the arm that end in one flat tendon.",
      action: "Straightens the elbow. It works against the biceps.",
      originSays: "Just below the shoulder socket (long head), and the back of the humerus (the other two)", insertionSays: "Olecranon of the ulna, the point of the elbow",
      origin: ["at below socket", "at back humerus"], insertion: ["at olecranon"],
      motion: { turns: [{ ...ELBOW, by: -88 }, NONE], undo: true },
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
