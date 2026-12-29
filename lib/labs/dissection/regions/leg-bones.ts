import { boneSet } from "../bones";
import { PLACED } from "../placed";
import { wholeLeg } from "../whole-arm";

// The left hip, leg and foot, set up like the arm (arm-bones.ts). The models
// have every part marked (demo/anatomy/leg-bones.mjs).

export const LEG_BONES = boneSet({
  id: "leg-bones", name: "The hip and leg bones", file: "leg-bones", tag: 60, scale: 0.4 / 1000, on: wholeLeg(PLACED.male), over: ["thigh", "leg"], wide: 130, long: 520,
  hello: "These are the bones of the left hip, leg and foot, right where they sit in the body. Pick one up.",
  bottom: "You’ve picked up every bone. Pick up any of them again, practice, or go on.",
  note: "The bones come from BodyParts3D, and one hip bone from the HuBMAP Human Reference Atlas. The smaller bones are smoothed. The key parts are marked on them by hand.",
  set: [
    {
      id: "hip", name: "Hip bone", also: ["hip", "coxal", "os coxae", "innominate", "pelvic"],
      says: "It starts out as three bones, the ilium, ischium and pubis, and they grow together in your teens. Two hip bones and the base of the spine make the pelvis.",
      parts: [
        { id: "hip ilium", name: "Ilium", also: [], job: "The wide wing at the top, which big hip muscles cover" },
        { id: "hip ischium", name: "Ischium", also: [], job: "The low back part of the hip bone, behind the big hole" },
        { id: "hip pubis", name: "Pubis", also: ["pubic"], job: "The front part of the hip bone, which reaches in to the middle of the body" },
        { id: "hip crest", name: "Iliac crest", also: ["crest of the ilium"], job: "The top edge, which you feel when you put your hands on your hips" },
        { id: "hip acetabulum", name: "Acetabulum", also: ["hip socket"], job: "The deep hip socket, where all three parts of the hip bone meet" },
        { id: "hip tuberosity", name: "Ischial tuberosity", also: ["sit bone", "sitting bone", "sitz bone"], job: "The rough bump you sit on, where the hamstrings start", on: "standard" },
        { id: "hip symphysis", name: "Pubic symphysis", also: ["symphysis pubis", "symphysis"], job: "Where the left and right hip bones meet in front, with a pad of cartilage between them", on: "standard" },
        { id: "hip foramen", name: "Obturator foramen", also: [], job: "A big hole, mostly closed by a sheet of tissue, that a nerve and blood vessels pass through", on: "standard" },
        { id: "hip asis", name: "Anterior superior iliac spine", also: ["ASIS"], job: "The front corner you can feel at your hip, where the sartorius starts", on: "extended", later: true },
        { id: "hip spine", name: "Ischial spine", also: ["spine of the ischium"], job: "A small point at the back, where a ligament from the sacrum attaches", on: "extended", later: true },
      ],
      check: { ask: "The hip socket is much deeper than the shoulder socket. What does that mean for the hip?", choices: ["It’s steadier, but it can’t move as far", "It moves further, but it slips out more easily", "It’s steadier, and it moves further"], right: "Right! The hip has to hold you up, so it trades some movement for a firm grip.", clue: "Can you swing your leg in as big a circle as your arm?" },
    },
    {
      id: "femur", name: "Femur", also: ["thigh"],
      says: "The thigh bone. It’s the longest and strongest bone in your body, about a quarter of your height.",
      parts: [
        { id: "femur head", name: "Head of the femur", also: ["head", "femoral head", "femur head"], job: "A round ball that turns in the hip socket" },
        { id: "femur neck", name: "Neck of the femur", also: ["neck", "femoral neck", "femur neck"], job: "The short, narrow part that holds the ball out from the shaft", on: "standard" },
        { id: "femur greater", name: "Greater trochanter", also: ["greater trochanter of the femur"], job: "The big bump you can feel on the side of your hip, where hip muscles pull" },
        { id: "femur medial", name: "Medial condyle", also: ["medial condyle of the femur", "medial femoral condyle"], job: "The inner of two rounded ends that roll on the tibia", on: "standard" },
        { id: "femur lateral", name: "Lateral condyle", also: ["lateral condyle of the femur", "lateral femoral condyle"], job: "The outer of two rounded ends that roll on the tibia", on: "standard" },
        { id: "femur lesser", name: "Lesser trochanter", also: ["lesser trochanter of the femur"], job: "A smaller bump on the inner side, where the main muscle that bends the hip pulls", on: "extended", later: true },
        { id: "femur line", name: "Linea aspera", also: [], job: "A rough ridge down the back of the shaft, where thigh muscles attach", on: "extended", later: true },
        { id: "femur inner", name: "Medial epicondyle", also: ["medial epicondyle of the femur"], job: "The bump on the inner side of the knee, where a ligament attaches", on: "extended", later: true },
        { id: "femur outer", name: "Lateral epicondyle", also: ["lateral epicondyle of the femur"], job: "The bump on the outer side of the knee, where a ligament attaches", on: "extended", later: true },
      ],
      check: { uses: ["hip"], ask: "When an older person breaks a hip, which bone is usually broken?", choices: ["The femur, near its top", "The hip bone, at its crest", "The femur, near the knee"], right: "Right! Most broken hips are breaks at the top of the femur, often through its narrow neck.", clue: "Look for a narrow place close to the hip joint." },
    },
    {
      id: "patella", name: "Patella", also: ["kneecap", "knee cap"],
      says: "The kneecap. It grows inside a tendon, the one from the big muscles on the front of your thigh.",
      parts: [],
      check: { ask: "The patella holds its tendon out from the knee joint. How does that help?", choices: ["The thigh muscles can straighten the knee with less force", "The knee can bend sideways", "The hamstrings can bend the knee with less force"], right: "Right! The tendon pulls from further out, like a longer handle on a wrench.", clue: "The tendon belongs to the muscles on the front of the thigh. What do they do to the knee?" },
    },
    {
      id: "tibia", name: "Tibia", also: ["shin", "shinbone"],
      says: "The shin bone. It carries nearly all your weight from the knee to the ankle.",
      parts: [
        { id: "tibia tuberosity", name: "Tibial tuberosity", also: ["tuberosity of the tibia", "tibia tuberosity"], job: "The bump just below your kneecap, where the muscles on the front of the thigh pull", on: "standard" },
        { id: "tibia malleolus", name: "Medial malleolus", also: ["inner ankle"], job: "The bump on the inner side of your ankle" },
        { id: "tibia medial", name: "Medial condyle of the tibia", also: ["medial condyle", "medial tibial condyle"], job: "The inner half of the flat top, which carries the femur", on: "extended", later: true },
        { id: "tibia lateral", name: "Lateral condyle of the tibia", also: ["lateral condyle", "lateral tibial condyle"], job: "The outer half of the flat top, which carries the femur", on: "extended", later: true },
        { id: "tibia border", name: "Anterior border", also: ["anterior border of the tibia", "anterior crest", "tibial crest"], job: "The sharp front edge you feel down your shin", on: "extended", later: true },
      ],
    },
    {
      id: "fibula", name: "Fibula", also: ["calf"],
      says: "The thin bone on the outer side of the lower leg. It carries very little weight, but many muscles start on it, and its lower end steadies the ankle.",
      parts: [
        { id: "fibula malleolus", name: "Lateral malleolus", also: ["outer ankle"], job: "The bump on the outer side of your ankle" },
        { id: "fibula head", name: "Head of the fibula", also: ["head", "fibular head", "fibula head"], job: "The knob below the outer side of the knee, where the biceps femoris pulls", on: "extended", later: true },
      ],
      easier: { uses: ["tibia", "femur"], ask: "Feel the bumps on both sides of your ankle. Which bone is the outer one part of?", choices: ["The fibula", "The tibia", "The femur"], right: "Right! The bump on the outer side is the end of the fibula, and the one on the inner side is the end of the tibia.", clue: "The tibia is on the big toe side of the leg." },
      check: { uses: ["tibia", "tarsals talus"], ask: "Feel the bumps on both sides of your ankle. Which bone is the outer one part of?", choices: ["The fibula", "The tibia", "The talus"], right: "Right! The bump on the outer side is the end of the fibula, and the one on the inner side is the end of the tibia.", clue: "The tibia is on the big toe side of the leg." },
    },
    {
      id: "tarsals", name: "Tarsals", also: ["tarsal", "tarsal bones", "ankle"], many: true,
      says: "Seven bones in the ankle and the back half of the foot. With the metatarsals they make the arches, which spring a little at every step.",
      parts: [
        { id: "tarsals talus", name: "Talus", also: ["ankle bone"], job: "The bone that sits under the tibia and takes your weight from it", bone: true, on: "standard" },
        { id: "tarsals calcaneus", name: "Calcaneus", also: ["heel"], job: "The heel bone, where the Achilles tendon pulls", bone: true, on: "standard" },
        { id: "tarsals navicular", name: "Navicular", also: [], job: "The bone at the top of the inner arch, in front of the talus", bone: true, on: "standard", later: true },
        { id: "tarsals cuboid", name: "Cuboid", also: [], job: "The bone on the outer side of the foot, in front of the heel bone", bone: true, on: "standard", later: true },
        { id: "tarsals cuneiforms", name: "Cuneiforms", also: ["cuneiform", "cuneiform bones"], job: "Three wedges side by side, behind the first three metatarsals", many: true, bone: true, on: "standard", later: true },
        { id: "tarsals medial", name: "Medial cuneiform", also: ["first cuneiform"], job: "The biggest of the three wedges, behind the first metatarsal", bone: true, on: "extended", later: true, of: "tarsals cuneiforms" },
        { id: "tarsals intermediate", name: "Intermediate cuneiform", also: ["middle cuneiform", "second cuneiform"], job: "The smallest of the three wedges, behind the second metatarsal", bone: true, on: "extended", later: true, of: "tarsals cuneiforms" },
        { id: "tarsals lateral", name: "Lateral cuneiform", also: ["third cuneiform"], job: "The wedge next to the cuboid, behind the third metatarsal", bone: true, on: "extended", later: true, of: "tarsals cuneiforms" },
      ],
      easier: { uses: ["metatarsals"], ask: "The tarsals and metatarsals build the arches of the foot. What do the arches do at every step?", choices: ["They flatten a little, then spring back", "They lock, so the foot can’t bend", "They lift the heel off the ground"], right: "Right! They work like springs, and they soften each step.", clue: "Press down on a bent ruler. What does it do when you let go?" },
      check: { uses: ["tibia", "tarsals talus", "tarsals calcaneus", "metatarsals"], ask: "You’re standing still. Your weight comes down the tibia. Which bone does it reach first?", choices: ["The talus", "The calcaneus", "A metatarsal"], right: "Right! The talus takes it, then shares it between the heel and the front of the foot.", clue: "Find the bone the tibia sits on." },
    },
    {
      id: "metatarsals", name: "Metatarsals", also: ["metatarsal", "metatarsal bones"], many: true,
      says: "Five long bones in the front half of the foot, one for each toe. The ball of your foot is where they meet the toes.",
      parts: [],
    },
    {
      id: "toes", name: "Phalanges", also: ["phalanx", "phalange", "phalanges of the foot", "toe", "toes"], many: true,
      says: "The bones of the toes. There are 14 in each foot, the same as in each hand: two in the big toe, and three in each of the others.",
      parts: [],
    },
  ],
});
