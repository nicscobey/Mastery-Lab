import { PLACED } from "../placed";
import { laid, type Motion, type Region } from "../region";

type Turn = Motion["turns"][number];
const UPPER = ["femur", "patella", "at condyles"], SHIN = ["tibia", "fibula", "at outer tibia", "at front fibula", "at outer fibula", "at soleus"], FOOT = ["foot", "at arch", "at sole", "at heel"], TOES = ["toes", "at toes"];
const ANKLE: Turn = { axis: [1, 0, 0], at: [2, -204, 14], low: -186, high: -218, by: 0, whole: [...FOOT, ...TOES], none: [...UPPER, ...SHIN] };
/** The sole turned out. */
const OUT: Turn = { ...ANKLE, axis: [0, 0, 1], at: [2, -224, 14] };
const TOE: Turn = { axis: [1, 0, 0.35], at: [60, -258, 116], low: -900, high: -901, by: 0, whole: TOES, none: [...UPPER, ...SHIN, ...FOOT] };
export const LEG: Region = {
  id: "leg", name: "The lower leg", file: "leg", tag: 70, scale: 0.8 / 1000, center: [0, 0, 0], on: laid(PLACED.male.leg),
  hello: "This is the left lower leg. Take the gold handle and peel back the skin.",
  leg: "lower", clear: true, wide: 70, long: 200, under: ["deep front", "deep back", "artery"], whole: [],
  bones: ["femur", "patella", "tibia", "fibula", "foot", "toes"], hidden: ["foot", "toes"],
  called: { femur: "Femur", patella: "Patella", tibia: "Tibia", fibula: "Fibula", foot: "Foot bones", toes: "Toe bones", "deep front": "Deep muscles of the front and side", "deep back": "Deep muscles of the calf", artery: "Tibial arteries" },
  back: true,
  layers: [
    { id: "skin", name: "Skin and fat", part: "skin", fold: { kind: "round", from: -72, to: 116, middle: -6, r: 52, open: 44, bend: 11 }, grip: [-14, 20, 40], says: "The front of the tibia has no muscle over it, only skin. That’s your shin, and it’s why a kick there hurts." },
    { id: "ta", name: "Tibialis anterior", part: "ta", full: "ta all", muscle: "ta", fold: { kind: "flat", from: [0, 0, 30], to: [40, 0, 24], along: [-1, 0, 0], out: [0, 0, 1], open: 146, bend: 7 }, grip: [22, 30, 44], says: "Anterior means in front. Lift your toes off the floor and you’ll feel it harden.", check: { ask: "This muscle is on the front of the shin, and its tendon goes to the top of the foot. What happens when it shortens?", choices: ["The foot lifts", "The foot points down", "The knee bends"], right: "Right! It pulls the foot up toward the shin.", clue: "Muscles only pull. Which way does a pull from above move the foot?" } },
    { id: "edl", name: "Extensor digitorum longus", part: "edl", full: "edl all", muscle: "edl", fold: { kind: "flat", from: [20, 0, 16], to: [48, 0, 8], along: [-0.9, 0, 0.44], out: [0.44, 0, 0.9], open: 146, bend: 6 }, grip: [34, 0, 16], says: "Extensor means it straightens, and digitorum means the toes. One tendon splits into four." },
    { id: "fl", name: "Fibularis longus", part: "fl", full: "fl all", muscle: "fl", fold: { kind: "flat", from: [30, 0, 16], to: [52, 0, -14], along: [-0.6, 0, 0.8], out: [0.8, 0, 0.6], open: 140, bend: 6 }, grip: [42, 40, 16], says: "It’s named after the bone it lies on. Its tendon goes behind the ankle and right under the foot. Next we turn the body over." },
    { id: "skin back", name: "Skin of the calf", part: "skin back", turn: 180, fold: { kind: "round", from: 120, to: 286, middle: -6, r: 52, open: 80, bend: 10 }, grip: [10, 20, -62], says: "That’s the calf. The two bulges are the two heads of one muscle." },
    { id: "gastroc", name: "Gastrocnemius", part: "gastroc", full: "gastroc all", muscle: "gastroc", turn: 180, fold: { kind: "flat", from: [0, -90, -40], to: [0, 150, -34], along: [0, -1, 0], out: [0, 0, -1], open: 112, bend: 16 }, grip: [0, -30, -46], says: "It folds up toward the knee, because it starts above it, on the femur. The soleus was right under it." },
    { id: "soleus", name: "Soleus", part: "soleus", full: "soleus all", muscle: "soleus", turn: 180, fold: { kind: "flat", from: [-38, 0, -20], to: [38, 0, -14], along: [-1, 0, 0], out: [0, 0, -1], open: 146, bend: 9 }, grip: [-6, 0, -28], says: "Both calf muscles pull on the heel through one tendon, the Achilles tendon. That’s every main muscle here.", check: { ask: "Which tendon do the gastrocnemius and the soleus share?", choices: ["The Achilles tendon", "The patellar tendon", "The hamstring tendon"], right: "Right! It’s the thickest tendon in the body. Doctors call it the calcaneal tendon.", clue: "You can feel it just above your heel." } },
  ],
  muscles: [
    { id: "ta", name: "Tibialis anterior", also: [], fibers: "It runs down just outside the shin, and its tendon crosses to the inner side of the foot.", action: "Lifts the foot, and turns the sole in.", originSays: "Outer side of the upper half of the tibia", insertionSays: "Medial cuneiform and base of the 1st metatarsal, on the inner side of the foot", origin: ["at outer tibia"], insertion: ["at arch"], motion: { turns: [{ ...ANKLE, by: -22 }, { ...OUT, by: -14 }] } },
    { id: "edl", name: "Extensor digitorum longus", also: ["edl", "extensor digitorum"], fibers: "Thin, beside the tibialis anterior. Its tendon splits into four, one for each small toe.", action: "Straightens the four small toes, and helps lift the foot.", originSays: "Front of the fibula, and the outer side of the top of the tibia", insertionSays: "Middle and end bones (phalanges) of the four small toes", origin: ["at front fibula"], insertion: ["at toes"], motion: { turns: [{ ...TOE, by: -30 }, { ...ANKLE, by: -14 }] } },
    { id: "fl", name: "Fibularis longus", also: ["peroneus longus"], fibers: "It runs down the outer side of the leg, and its tendon goes behind the ankle and under the foot.", action: "Turns the sole out, and helps point the foot down.", originSays: "Head and outer side of the upper half of the fibula", insertionSays: "Medial cuneiform and base of the 1st metatarsal, from underneath", origin: ["at outer fibula"], insertion: ["at sole"], motion: { turns: [{ ...ANKLE, by: 14 }, { ...OUT, by: 20 }] } },
    { id: "gastroc", name: "Gastrocnemius", also: ["gastroc", "gastrocs", "calf muscle"], fibers: "Two heads, side by side. It crosses the knee and the ankle.", action: "Points the foot down, and helps bend the knee.", originSays: "Lower end of the femur, at the back: one head on each side", insertionSays: "Heel bone, through the Achilles tendon", origin: ["at condyles"], insertion: ["at heel"], motion: { turns: [{ ...ANKLE, by: 36 }, { ...OUT, by: 0 }] } },
    { id: "soleus", name: "Soleus", also: [], fibers: "Wide and flat, under the gastrocnemius. It crosses only the ankle.", action: "Points the foot down, whether the knee is bent or straight.", originSays: "Back of the fibula and tibia, at the top", insertionSays: "Heel bone, through the Achilles tendon", origin: ["at soleus"], insertion: ["at heel"], motion: { turns: [{ ...ANKLE, by: 36 }, { ...OUT, by: 0 }] } },
  ],
  places: [
    { id: "at outer tibia", name: "Outer side of the tibia" }, { id: "at front fibula", name: "Front of the fibula" }, { id: "at outer fibula", name: "Outer side of the fibula" }, { id: "at condyles", name: "Lower end of the femur, back" }, { id: "at soleus", name: "Back of the fibula and tibia" },
    { id: "at arch", name: "Arch of the foot, inner side" }, { id: "at sole", name: "Arch of the foot, from underneath" }, { id: "at toes", name: "Bones of the small toes" }, { id: "at heel", name: "Heel bone" },
  ],
  labels: [
    { text: "Skin", at: [20, 40, 52], from: 0, to: 0 },
    { text: "Tibialis anterior", at: [26, 50, 42], from: 1, to: 1 },
    { text: "Extensor digitorum longus", at: [36, -40, 14], from: 1, to: 2 },
    { text: "Fibularis longus", at: [48, 60, -4], from: 1, to: 3 },
    { text: "Tibia", at: [-2, 0, 42], from: 1, to: 4 },
    { text: "Gastrocnemius", at: [-32, 90, -36], from: 5, to: 5 },
    { text: "Soleus", at: [-30, -20, -24], from: 5, to: 6 },
    { text: "Deep muscles of the calf", at: [2, 20, -16], from: 7, to: 7 },
    { text: "Fibula", at: [22, -120, -4], from: 7, to: 7 },
  ],
  bottom: "Front and back are both open. What’s left are the deep muscles, the bones and two arteries.",
  note: "Every muscle, bone and vessel comes from BodyParts3D. The deep muscles are shown together, without their own names. The small muscles of the foot are left out.",
};
