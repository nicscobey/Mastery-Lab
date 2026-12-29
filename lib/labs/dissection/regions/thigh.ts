import { PLACED } from "../placed";
import { laid, type Motion, type Region } from "../region";

type Turn = Motion["turns"][number];
const PELVIS = ["pelvis", "at asis", "at aiis", "at pubis", "at ischium"], FEMUR = ["femur", "patella", "at outer femur", "at inner femur", "at patella", "at line"], SHIN = ["tibia", "fibula", "at tuberosity", "at pes", "at fibula", "at back tibia"];
const KNEE: Turn = { axis: [1, 0, 0], at: [-5, -238, -4], low: -212, high: -262, by: 0, whole: SHIN, none: [...PELVIS, ...FEMUR] };
const HIP: Turn = { axis: [1, 0, 0], at: [-26, 199, -7], low: 232, high: 168, by: 0, whole: [...FEMUR, ...SHIN], none: PELVIS };
/** The thigh swung in toward the other one. */
const IN: Turn = { ...HIP, axis: [0, 0, 1] };
export const THIGH: Region = {
  id: "thigh", name: "The thigh", file: "thigh", tag: 90, scale: 0.74 / 1000, center: [0, 0, 0], on: laid(PLACED.male.thigh),
  hello: "This is the left thigh. Take the gold handle and peel back the skin.",
  leg: "upper", clear: true, wide: 92, long: 280, under: ["deep front", "deep inside", "artery", "vein"], whole: [],
  bones: ["femur", "pelvis", "patella", "tibia", "fibula"],
  called: { femur: "Femur", pelvis: "Hip bone", patella: "Patella", tibia: "Tibia", fibula: "Fibula", "deep front": "Vastus intermedius", "deep inside": "Deep adductors", artery: "Femoral artery", vein: "Femoral vein" },
  back: true,
  layers: [
    { id: "skin", name: "Skin and fat", part: "skin", fold: { kind: "round", from: -112, to: 98, middle: 0, r: 76, open: 42, bend: 14 }, grip: [-10, -20, 82], says: "These are some of the biggest muscles you have. The long, thin one that crosses over them all is the sartorius." },
    { id: "sartorius", name: "Sartorius", part: "sartorius", muscle: "sartorius", fold: { kind: "flat", from: [24, 0, 40], to: [-78, 0, 40], along: [0.993, -0.115, 0], out: [0, 0, 1], open: 150, bend: 9 }, grip: [-24, 90, 52], says: "That’s the longest muscle in the body. It runs from the hip to the inside of the knee." },
    { id: "rf", name: "Rectus femoris", part: "rf", muscle: "rf", fold: { kind: "flat", from: [56, 0, 50], to: [-12, 0, 50], along: [1, 0, 0], out: [0, 0, 1], open: 158, bend: 12 }, grip: [22, 20, 66], says: "That’s the first of the four muscles called the quadriceps. The other three are under it and beside it.", check: { ask: "The rectus femoris crosses the hip and the knee. What can it do that the other three can’t?", choices: ["Bend the hip", "Straighten the knee", "Bend the knee"], right: "Right! The other three start on the femur, so they only move the knee.", clue: "All four straighten the knee. Which joint does only this one cross as well?" } },
    { id: "vl", name: "Vastus lateralis", part: "vl", muscle: "vl", fold: { kind: "flat", from: [-6, 0, 20], to: [62, 0, 6], along: [-1, 0, 0], out: [0, 0, 1], open: 148, bend: 12 }, grip: [44, -40, 44], says: "Lateral means toward the outside. Now you can see the vastus intermedius, right on the front of the bone." },
    { id: "vm", name: "Vastus medialis", part: "vm", muscle: "vm", fold: { kind: "flat", from: [12, 0, 30], to: [-56, 0, 24], along: [1, 0, 0], out: [0, 0, 1], open: 146, bend: 11 }, grip: [-30, -120, 56], says: "Medial means toward the middle. It makes the bulge just above the inside of your knee." },
    { id: "al", name: "Adductor longus", part: "al", muscle: "al", fold: { kind: "flat", from: [4, 0, 26], to: [-84, 0, 36], along: [1, 0, 0], out: [0, 0, 1], open: 140, bend: 9 }, grip: [-34, 70, 40], says: "Adduct means to bring toward the middle. That’s what this one does to the thigh." },
    { id: "gracilis", name: "Gracilis", part: "gracilis", muscle: "gracilis", fold: { kind: "flat", from: [-50, 0, 10], to: [-90, 0, 0], along: [0.997, -0.07, 0], out: [0, 0, 1], open: 140, bend: 7 }, grip: [-72, 0, 14], says: "A long, thin strap down the inside. That’s the front done. Next we turn the body over." },
    { id: "skin back", name: "Skin of the back of the thigh", part: "skin back", turn: 180, fold: { kind: "round", from: 102, to: 246, middle: 0, r: 76, open: 80, bend: 12 }, grip: [20, -60, -72], says: "The three muscles here are the hamstrings. You can feel their tendons on each side of the back of your knee." },
    { id: "bf", name: "Biceps femoris", part: "bf", muscle: "bf", turn: 180, fold: { kind: "flat", from: [-40, 0, -34], to: [32, 0, -26], along: [-1, 0, 0], out: [0, 0, -1], open: 146, bend: 11 }, grip: [0, -60, -62], says: "The biceps of the leg. It has two heads too, like the one in your arm.", check: { ask: "The quadriceps straighten the knee. What do the hamstrings do to it?", choices: ["Bend it", "Straighten it too", "Nothing: they only move the hip"], right: "Right! They pull on the back of the lower leg, so the knee bends.", clue: "They end on the back and sides of the lower leg, just under the knee. Which way would that pull it?" } },
    { id: "st", name: "Semitendinosus", part: "st", muscle: "st", turn: 180, fold: { kind: "flat", from: [-24, 0, -40], to: [-72, 0, -34], along: [1, 0, 0], out: [0, 0, -1], open: 146, bend: 8 }, grip: [-50, 0, -58], says: "Half of it is tendon, and that’s where its name comes from." },
    { id: "sm", name: "Semimembranosus", part: "sm", muscle: "sm", turn: 180, fold: { kind: "flat", from: [-16, 0, -28], to: [-82, 0, -24], along: [1, 0, 0], out: [0, 0, -1], open: 146, bend: 9 }, grip: [-54, -60, -44], says: "That’s the last hamstring, and every main muscle of the thigh." },
  ],
  muscles: [
    { id: "sartorius", name: "Sartorius", also: ["tailor’s muscle", "tailors muscle"], fibers: "A long strap that crosses the front of the thigh at a slant.", action: "Bends the hip and the knee and turns the thigh out, as when you cross your legs.", originSays: "Front corner of the hip bone (anterior superior iliac spine)", insertionSays: "Inner side of the top of the tibia", origin: ["at asis"], insertion: ["at pes"], motion: { turns: [{ ...KNEE, by: 62 }, { ...HIP, by: -40 }] } },
    { id: "rf", name: "Rectus femoris", also: [], fibers: "It runs straight down the middle of the front of the thigh.", action: "Straightens the knee and bends the hip.", originSays: "Hip bone, just above the hip joint (anterior inferior iliac spine)", insertionSays: "Patella, and through its ligament the tibial tuberosity", origin: ["at aiis"], insertion: ["at patella", "at tuberosity"], motion: { turns: [{ ...KNEE, by: 80 }, { ...HIP, by: 0 }], undo: true } },
    { id: "vl", name: "Vastus lateralis", also: [], fibers: "The big muscle on the outer side of the thigh.", action: "Straightens the knee, and pulls the kneecap outward.", originSays: "Outer side of the femur, down to the ridge on its back", insertionSays: "Patella, and through its ligament the tibial tuberosity", origin: ["at outer femur"], insertion: ["at patella", "at tuberosity"], motion: { turns: [{ ...KNEE, by: 80 }, { ...HIP, by: 0 }], undo: true } },
    { id: "vm", name: "Vastus medialis", also: [], fibers: "It is on the inner side, and its lowest fibers run almost sideways to the kneecap.", action: "Straightens the knee, and pulls the kneecap inward.", originSays: "Inner side of the femur, down to the ridge on its back", insertionSays: "Patella, and through its ligament the tibial tuberosity", origin: ["at inner femur"], insertion: ["at patella", "at tuberosity"], motion: { turns: [{ ...KNEE, by: 80 }, { ...HIP, by: 0 }], undo: true } },
    { id: "al", name: "Adductor longus", also: [], fibers: "It fans out from one point on the pubis to the back of the femur.", action: "Pulls the thigh in toward the other one.", originSays: "Pubis", insertionSays: "Ridge down the back of the femur (linea aspera), its middle third", origin: ["at pubis"], insertion: ["at line"], motion: { turns: [{ ...KNEE, by: 0 }, { ...IN, by: -14 }] } },
    { id: "gracilis", name: "Gracilis", also: [], fibers: "A thin strap down the inside of the thigh, past the knee.", action: "Pulls the thigh in, and helps bend the knee.", originSays: "Pubis", insertionSays: "Inner side of the top of the tibia", origin: ["at pubis"], insertion: ["at pes"], motion: { turns: [{ ...KNEE, by: 40 }, { ...IN, by: -10 }] } },
    { id: "bf", name: "Biceps femoris", also: [], fibers: "Two heads, on the outer side of the back of the thigh.", action: "Bends the knee and turns the lower leg out, and swings the thigh back.", originSays: "Ischial tuberosity (long head), and the ridge down the back of the femur (short head)", insertionSays: "Head of the fibula", origin: ["at ischium", "at line"], insertion: ["at fibula"], motion: { turns: [{ ...KNEE, by: 70 }, { ...HIP, by: 12 }] } },
    { id: "st", name: "Semitendinosus", also: [], fibers: "On the inner side of the back, with a long tendon like a cord.", action: "Bends the knee and turns the lower leg in, and swings the thigh back.", originSays: "Ischial tuberosity, the bone you sit on", insertionSays: "Inner side of the top of the tibia", origin: ["at ischium"], insertion: ["at pes"], motion: { turns: [{ ...KNEE, by: 70 }, { ...HIP, by: 12 }] } },
    { id: "sm", name: "Semimembranosus", also: [], fibers: "Wide and flat, under the semitendinosus.", action: "Bends the knee and turns the lower leg in, and swings the thigh back.", originSays: "Ischial tuberosity, the bone you sit on", insertionSays: "Back of the inner side of the tibia, at the top (medial condyle)", origin: ["at ischium"], insertion: ["at back tibia"], motion: { turns: [{ ...KNEE, by: 70 }, { ...HIP, by: 12 }] } },
  ],
  places: [
    { id: "at asis", name: "Front corner of the hip bone" }, { id: "at aiis", name: "Hip bone, just above the hip joint" }, { id: "at pubis", name: "Pubis" }, { id: "at ischium", name: "Ischial tuberosity" },
    { id: "at outer femur", name: "Outer side of the femur" }, { id: "at inner femur", name: "Inner side of the femur" }, { id: "at line", name: "Ridge down the back of the femur" },
    { id: "at patella", name: "Patella" }, { id: "at tuberosity", name: "Tibial tuberosity" }, { id: "at pes", name: "Inner side of the top of the tibia" }, { id: "at fibula", name: "Head of the fibula" }, { id: "at back tibia", name: "Back of the top of the tibia" },
  ],
  labels: [
    { text: "Skin", at: [30, 60, 86], from: 0, to: 0 },
    { text: "Sartorius", at: [-10, 130, 54], from: 1, to: 1 },
    { text: "Rectus femoris", at: [26, 40, 66], from: 1, to: 2 },
    { text: "Vastus lateralis", at: [50, -20, 40], from: 1, to: 3 },
    { text: "Vastus medialis", at: [-32, -130, 56], from: 1, to: 4 },
    { text: "Adductor longus", at: [-44, 90, 40], from: 1, to: 5 },
    { text: "Gracilis", at: [-74, 0, 14], from: 1, to: 6 },
    { text: "Vastus intermedius", at: [14, 0, 40], from: 4, to: 7 },
    { text: "Femoral artery", at: [-50, 20, 32], from: 6, to: 7 },
    { text: "Patella", at: [-6, -234, 34], from: 5, to: 7 },
    { text: "Biceps femoris", at: [10, -60, -62], from: 8, to: 8 },
    { text: "Semitendinosus", at: [-46, 0, -58], from: 8, to: 9 },
    { text: "Semimembranosus", at: [-60, -80, -44], from: 8, to: 10 },
    { text: "Deep adductors", at: [-40, 20, -20], from: 11, to: 11 },
    { text: "Femur", at: [-6, -160, -8], from: 11, to: 11 },
  ],
  bottom: "Front and back are both open. What’s left are the deep muscles, the femur, and the femoral artery and vein.",
  note: "Every muscle, bone and vessel comes from BodyParts3D. Left out: the gluteal muscles, and the tensor fasciae latae with its long band down the outside. The deep adductors are shown together, without their own names.",
};
