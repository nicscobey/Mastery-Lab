import { PLACED } from "../placed";
import { laid, type Motion, type Region } from "../region";

const LOWER = ["ulna"], RADIUS = ["radius", "at styloid", "at mid radius"], PALM = ["hand", "at second front", "at second back", "at pisiform", "at fifth"], KNUCKLE = ["fingers"], TIPS = ["tips", "at finger fronts", "at finger backs"], UPPER = ["humerus", "at medial", "at lateral", "at ridge"];
type Turn = Motion["turns"][number];
const WRIST: Turn = { axis: [1, 0, 0], at: [0, -124, 1], low: -108, high: -138, by: 0, whole: [...PALM, ...KNUCKLE, ...TIPS], none: [...UPPER, ...LOWER, ...RADIUS] };
const TILT: Turn = { ...WRIST, axis: [0, 0, 1] };
const FINGERTIPS: Turn = { axis: [1, 0, 0], at: [-10, -240, 7], low: -232, high: -248, by: 0, whole: TIPS, none: [...UPPER, ...LOWER, ...RADIUS, ...PALM, ...KNUCKLE] };
const FINGERS: Turn = { axis: [1, 0, 0], at: [-10, -205, 5], low: -196, high: -214, by: 0, whole: [...KNUCKLE, ...TIPS], none: [...UPPER, ...LOWER, ...RADIUS, ...PALM] };
const BEND: Turn = { axis: [1, 0, 0], at: [2, 126, 0], low: 146, high: 106, by: 0, whole: [...LOWER, ...RADIUS, ...PALM, ...KNUCKLE, ...TIPS], none: UPPER };
/** The radius turns round the ulna, and the hand goes with it. */
const PRONATE: Turn = { axis: [0.118, 0.993, 0.017], at: [12, 110, 4], low: 92, high: 14, by: 0, whole: [...RADIUS, ...PALM, ...KNUCKLE, ...TIPS], none: [...UPPER, ...LOWER] };
export const FOREARM: Region = {
  id: "forearm", name: "The forearm", file: "forearm", tag: 50, scale: 0.95 / 1000, center: [0, 0, 0], on: laid(PLACED.male.forearm),
  hello: "This is the left forearm, palm up. Take the gold handle and peel back the skin.",
  onArm: true, clear: true, wide: 60, long: 125, under: ["deep front", "deep back", "artery"], whole: [],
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
    { id: "br", name: "Brachioradialis", also: ["brachio radialis"], fibers: "A long muscle down the thumb side of the forearm.", action: "Bends the elbow, best with the thumb up.", originSays: "Ridge above the lateral epicondyle of the humerus", insertionSays: "Lower end of the radius, on the thumb side (styloid process)", origin: ["at ridge"], insertion: ["at styloid"], motion: { turns: [{ ...BEND, by: -80 }, { ...BEND, by: 0 }] } },
    { id: "fcu", name: "Flexor carpi ulnaris", also: ["fcu"], fibers: "It runs down the little-finger side.", action: "Bends the wrist and tilts it toward the little finger.", originSays: "Medial epicondyle of the humerus, and the back of the ulna", insertionSays: "Pisiform, and on to the hamate and the 5th metacarpal", origin: ["at medial"], insertion: ["at pisiform"], motion: { turns: [{ ...WRIST, by: -42 }, { ...TILT, by: -20 }] } },
    { id: "fcr", name: "Flexor carpi radialis", also: ["fcr"], fibers: "It slants from the inner elbow toward the thumb side of the wrist.", action: "Bends the wrist and tilts it toward the thumb.", originSays: "Medial epicondyle of the humerus", insertionSays: "Bases of the 2nd and 3rd metacarpals, on the palm side", origin: ["at medial"], insertion: ["at second front"], motion: { turns: [{ ...WRIST, by: -42 }, { ...TILT, by: 14 }] } },
    { id: "pt", name: "Pronator teres", also: ["pronator"], fibers: "Short, and slanted across the top of the forearm.", action: "Turns the palm down, and helps bend the elbow.", originSays: "Medial epicondyle of the humerus, and the coronoid process of the ulna", insertionSays: "Outer side of the radius, halfway down", origin: ["at medial"], insertion: ["at mid radius"], motion: { turns: [{ ...PRONATE, by: -120 }, { ...PRONATE, by: 0 }] } },
    { id: "fds", name: "Flexor digitorum superficialis", also: ["fds", "flexor digitorum"], fibers: "A wide muscle that splits into four tendons.", action: "Bends the four fingers at their middle joints.", originSays: "Medial epicondyle of the humerus, the coronoid process of the ulna, and the radius", insertionSays: "Middle bones (phalanges) of the four fingers", origin: ["at medial"], insertion: ["at finger fronts"], motion: { turns: [{ ...FINGERTIPS, by: -62 }, { ...FINGERS, by: -45 }] } },
    { id: "ecr", name: "Extensor carpi radialis", also: ["ecr", "extensor carpi radialis longus", "extensor carpi radialis brevis"], fibers: "Two muscles, longus and brevis, side by side.", action: "Bends the wrist back and tilts it toward the thumb.", originSays: "Ridge above the lateral epicondyle (longus), and the lateral epicondyle (brevis)", insertionSays: "Bases of the 2nd (longus) and 3rd (brevis) metacarpals, on the back", origin: ["at lateral"], insertion: ["at second back"], motion: { turns: [{ ...WRIST, by: 42 }, { ...TILT, by: 12 }] } },
    { id: "ed", name: "Extensor digitorum", also: ["ed", "extensor digitorum communis"], fibers: "One belly with four tendons, one for each finger.", action: "Straightens the four fingers, and helps bend the wrist back.", originSays: "Lateral epicondyle of the humerus", insertionSays: "Middle and end bones (phalanges) of the four fingers, on the back", origin: ["at lateral"], insertion: ["at finger backs"], motion: { turns: [{ ...FINGERTIPS, by: -58 }, { ...FINGERS, by: -55 }], undo: true } },
    { id: "ecu", name: "Extensor carpi ulnaris", also: ["ecu"], fibers: "It runs down the back, on the little-finger side.", action: "Bends the wrist back and tilts it toward the little finger.", originSays: "Lateral epicondyle of the humerus, and the back of the ulna", insertionSays: "Base of the 5th metacarpal", origin: ["at lateral"], insertion: ["at fifth"], motion: { turns: [{ ...WRIST, by: 42 }, { ...TILT, by: -18 }] } },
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
