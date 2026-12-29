import type { LabInfo } from "../registry";

// The dissection table's labs, one for each region of the body: a teacher
// assigns the region the class is on, and each has its own score. What's in a
// region is in regions/; this is only what the catalog says, so pages that
// list labs don't load the rest. A new region adds one entry here.

const PREFIX = "dissection-";

const shared = {
  subject: "biology",
  modes: ["guided", "free_play"],
  status: "available",
  standards: ["HS-LS1-2"],
  picture: { from: "from-rose-700", to: "to-slate-700", emoji: "🫀" },
} satisfies Partial<LabInfo>;

/** `region` is the region's id in regions.ts. */
const lab = (region: string, info: { name: string; summary: string; story: string; what: string; minutes: number; layers: number; keywords: string[]; under: string }): LabInfo => ({
  ...shared,
  id: PREFIX + region,
  name: info.name,
  unit: "Muscles",
  summary: info.summary,
  story: info.story,
  teacherSummary: `Students peel back ${info.what} one layer at a time on a body lying on a dissection table, male or female, answer quick checks on the way, and finish with a lab practical of 10 questions: names, actions, origins and insertions. Guided mode is scored out of 100: 20 for the dissection, 20 for the quick checks and 60 for the practical, with a plain-language reason for every point lost. Each attempt gets its own practical. Free play has every region and isn't scored.`,
  minutes: info.minutes,
  trials: `${info.layers} layers and a practical`,
  keywords: ["anatomy", "dissection", "muscle", "origin", "insertion", "action", "skeleton", "body", ...info.keywords],
  steps: [
    "Choose the region on the body, then peel back the skin.",
    `Peel back ${info.under} one at a time, and answer the quick checks.`,
    "Look closer at any muscle: what it does, and where it starts and ends.",
    "Practice names, actions, origins and insertions as much as you like.",
    "Take the lab practical: 10 questions, with no labels and no hints.",
  ],
});

export const DISSECTIONS: LabInfo[] = [
  lab("abs", {
    name: "Dissection: the abs",
    summary: "Peel back the wall of the belly, layer by layer, and find what each muscle does.",
    story: "The “six-pack” is only one of four muscles in the wall of your belly. You’ll peel them back one at a time, see which way the fibers of each one run, and find out what that has to do with its job.",
    what: "the skin and the four muscles of the abdominal wall",
    under: "the four muscles of the belly wall",
    minutes: 30,
    layers: 5,
    keywords: ["abs", "abdominal", "oblique", "rectus abdominis", "transversus", "core", "trunk"],
  }),
  lab("arm", {
    name: "Dissection: the upper arm",
    summary: "Peel back the deltoid, the biceps and what they hide, then turn the body over for the triceps.",
    story: "Bend your elbow and feel the biceps harden. There’s another muscle right under it doing half of the work. You’ll peel back the upper arm to find it, then turn the body over to see what straightens the arm again.",
    what: "the skin and five muscles of the shoulder and upper arm, front and back,",
    under: "five muscles, front and back,",
    minutes: 35,
    layers: 7,
    keywords: ["arm", "biceps", "triceps", "deltoid", "brachialis", "humerus", "elbow", "shoulder"],
  }),
  lab("forearm", {
    name: "Dissection: the forearm",
    summary: "Find the muscles that move your wrist and fingers, and the long tendons that do it.",
    story: "Wiggle your fingers and watch your forearm move. Most of the muscles that work your hand aren’t in your hand. You’ll peel back the forearm, front and back, and follow their tendons out to the fingers.",
    what: "the skin and eight muscles of the forearm, front and back,",
    under: "eight muscles, front and back,",
    minutes: 45,
    layers: 10,
    keywords: ["forearm", "wrist", "fingers", "hand", "flexor", "extensor", "radius", "ulna", "tendon", "pronator"],
  }),
  lab("thigh", {
    name: "Dissection: the thigh",
    summary: "Peel back the quadriceps, then turn the body over for the hamstrings that work against them.",
    story: "Your thigh has the longest muscle in your body and some of the biggest. You’ll peel them back one at a time, find out which ones straighten your knee and which ones bend it, and see why some of them move your hip too.",
    what: "the skin and nine muscles of the thigh, front, inside and back,",
    under: "nine muscles, front and back,",
    minutes: 45,
    layers: 11,
    keywords: ["leg", "thigh", "quadriceps", "quads", "hamstrings", "sartorius", "adductor", "femur", "knee", "hip", "vastus"],
  }),
  lab("leg", {
    name: "Dissection: the lower leg",
    summary: "Peel back the shin and the calf, and find what lifts your foot and what pushes you off the ground.",
    story: "Stand on your toes and feel your calf harden. Two muscles are doing that, through one tendon. You’ll peel back the lower leg, front and back, and follow each muscle down to the foot.",
    what: "the skin and five muscles of the lower leg, front and back,",
    under: "five muscles, front and back,",
    minutes: 35,
    layers: 7,
    keywords: ["leg", "calf", "shin", "ankle", "foot", "gastrocnemius", "soleus", "tibialis", "fibularis", "tibia", "fibula", "achilles", "tendon"],
  }),
  {
    ...shared,
    id: `${PREFIX}arm-bones`,
    name: "Bones: the shoulder and arm",
    unit: "Bones and joints",
    summary: "Pick up the bones of the shoulder, arm and hand one at a time, and learn what their key parts are for.",
    story: "Feel the point of your elbow, then the bump on each side of it. Those are parts of two different bones. You’ll pick up each bone of the shoulder and arm, turn it over in your hand, and find out what its bumps, knobs and notches do.",
    teacherSummary: "Students pick up the bones of the shoulder, arm and hand from a body lying on a dissection table, male or female, and turn each one to find its key parts. How many depends on the class’s bone list: 8 bones and 4 key parts on the Essentials list, 8 and 15 on Standard, 16 and 26 on Extended. They answer quick checks on the way and finish with a lab practical of about 10 questions: bones to name, parts to name, and what’s true of a part. Nothing is asked that isn’t on the class’s list. Guided mode is scored out of 100: 20 for picking up the bones, 20 for the quick checks and 60 for the practical, with a plain-language reason for every point lost. Each attempt gets its own practical. Free play has every region and isn't scored.",
    minutes: 35,
    trials: "Bones to pick up and a practical",
    keywords: ["anatomy", "bone", "bones", "skeleton", "skeletal", "landmark", "joint", "clavicle", "scapula", "humerus", "radius", "ulna", "carpals", "metacarpals", "phalanges", "elbow", "shoulder", "hand", "arm", "body"],
    steps: [
      "Choose the bones on the body, and pick one up.",
      "Turn it any way, find its key parts, and answer the quick checks.",
      "Do the same for every bone of the shoulder, arm and hand.",
      "Practice the names, and what each part is for, as much as you like.",
      "Take the lab practical: about 10 questions, with no labels and no hints.",
    ],
  },
  {
    ...shared,
    id: `${PREFIX}leg-bones`,
    name: "Bones: the hip and leg",
    unit: "Bones and joints",
    summary: "Pick up the bones of the hip, leg and foot one at a time, and learn what their key parts are for.",
    story: "Put your hands on your hips, then feel the bumps on both sides of your ankle. You just touched three different bones. You’ll pick up each bone of the hip, leg and foot, turn it over in your hand, and find out how its shape helps you stand and walk.",
    teacherSummary: "Students pick up the bones of the hip, leg and foot from a body lying on a dissection table, male or female, and turn each one to find its key parts. How many depends on the class’s bone list: 8 bones and 9 key parts on the Essentials list, 13 and 16 on Standard, 15 and 26 on Extended. They answer quick checks on the way and finish with a lab practical of about 10 questions: bones to name, parts to name, and what’s true of a part. Nothing is asked that isn’t on the class’s list. Guided mode is scored out of 100: 20 for picking up the bones, 20 for the quick checks and 60 for the practical, with a plain-language reason for every point lost. Each attempt gets its own practical. Free play has every region and isn't scored.",
    minutes: 40,
    trials: "Bones to pick up and a practical",
    keywords: ["anatomy", "bone", "bones", "skeleton", "skeletal", "landmark", "joint", "hip", "pelvis", "ilium", "ischium", "pubis", "femur", "patella", "tibia", "fibula", "tarsals", "metatarsals", "phalanges", "knee", "ankle", "foot", "leg", "body"],
    steps: [
      "Choose the bones on the body, and pick one up.",
      "Turn it any way, find its key parts, and answer the quick checks.",
      "Do the same for every bone of the hip, leg and foot.",
      "Practice the names, and what each part is for, as much as you like.",
      "Take the lab practical: about 10 questions, with no labels and no hints.",
    ],
  },
  {
    ...shared,
    id: `${PREFIX}trunk-bones`,
    name: "Bones: the spine and chest",
    unit: "Bones and joints",
    summary: "Pick up the spine and the rib cage group by group, and learn what their key parts are for.",
    story: "Run a finger down the middle of your back and you’ll feel a row of bumps. Each one is part of a different bone. You’ll pick up the spine from neck to tailbone, then the sternum and the ribs, and find out how they hold you up, let you bend, and guard your heart.",
    teacherSummary: "Students pick up the bones of the spine and chest from a body lying on a dissection table, male or female, and turn each one to find its key parts. How many depends on the class’s bone list: 7 bones and 7 key parts on the Essentials list, 9 and 12 on Standard, 9 and 14 on Extended. They answer quick checks on the way and finish with a lab practical of about 10 questions: bones to name, parts to name, and what’s true of a part. Nothing is asked that isn’t on the class’s list. Guided mode is scored out of 100: 20 for picking up the bones, 20 for the quick checks and 60 for the practical, with a plain-language reason for every point lost. Each attempt gets its own practical. Free play has every region and isn't scored.",
    minutes: 35,
    trials: "Bones to pick up and a practical",
    keywords: ["anatomy", "bone", "bones", "skeleton", "skeletal", "landmark", "joint", "spine", "backbone", "vertebra", "vertebrae", "cervical", "thoracic", "lumbar", "atlas", "axis", "sacrum", "coccyx", "sternum", "ribs", "chest", "back", "neck", "body"],
    steps: [
      "Choose the bones on the body, and pick one up.",
      "Turn it any way, find its key parts, and answer the quick checks.",
      "Do the same for every bone of the spine and chest.",
      "Practice the names, and what each part is for, as much as you like.",
      "Take the lab practical: about 10 questions, with no labels and no hints.",
    ],
  },
  {
    ...shared,
    id: `${PREFIX}skull-bones`,
    name: "Bones: the skull",
    unit: "Bones and joints",
    summary: "Pick up the bones of the skull one at a time, find the seams between them, and learn what their key parts are for.",
    story: "Your skull feels like one solid piece, but it’s a puzzle of bones with zigzag seams. You’ll pick up each big bone of the head and face, find the bump behind your ear and the hole for your spinal cord, and see which bone moves when you talk.",
    teacherSummary: "Students pick up the bones of the skull from a body lying on a dissection table, male or female, and turn each one to find its key parts. How many depends on the class’s bone list: 7 bones and 2 key parts on the Essentials list, 15 and 13 on Standard, 15 and 15 on Extended. They answer quick checks on the way and finish with a lab practical of about 10 questions: bones to name, parts to name, and what’s true of a part. Nothing is asked that isn’t on the class’s list. Guided mode is scored out of 100: 20 for picking up the bones, 20 for the quick checks and 60 for the practical, with a plain-language reason for every point lost. Each attempt gets its own practical. Free play has every region and isn't scored.",
    minutes: 40,
    trials: "Bones to pick up and a practical",
    keywords: ["anatomy", "bone", "bones", "skeleton", "skeletal", "landmark", "joint", "skull", "cranium", "head", "face", "frontal", "parietal", "temporal", "occipital", "sphenoid", "ethmoid", "zygomatic", "maxilla", "nasal", "mandible", "jaw", "suture", "sinus", "body"],
    steps: [
      "Choose the bones on the body, and pick one up.",
      "Turn it any way, find its key parts, and answer the quick checks.",
      "Do the same for every bone of the skull.",
      "Practice the names, and what each part is for, as much as you like.",
      "Take the lab practical: about 10 questions, with no labels and no hints.",
    ],
  },
];

export const isDissection = (labId: string) => DISSECTIONS.some((l) => l.id === labId);
/** The class's bone list decides what it teaches and asks. */
export const usesBoneList = (labId: string) => isDissection(labId) && labId.endsWith("-bones");
/** "dissection-abs" is about the region "abs". */
export const regionIdOf = (labId: string) => labId.slice(PREFIX.length);
export const labIdOf = (regionId: string) => PREFIX + regionId;
