import { boneSet } from "../bones";
import { PLACED } from "../placed";
import { wholeArm } from "../whole-arm";

// The left shoulder, arm and hand. `on` says which list a bone or part starts
// on (bones.ts): Essentials unless given. The models have every part marked
// (demo/anatomy/bones.mjs).

export const ARM_BONES = boneSet({
  id: "arm-bones", name: "The shoulder and arm bones", file: "arm-bones", tag: 40, scale: 0.5 / 1000, on: wholeArm(PLACED.male), onArm: true, over: ["arm", "forearm"], wide: 120, long: 380,
  hello: "These are the bones of the left shoulder, arm and hand, right where they sit in the body. Pick one up.",
  bottom: "You’ve picked up every bone. Pick up any of them again, practice, or go on.",
  note: "Every bone comes from BodyParts3D. The smaller bones are smoothed. The key parts are marked on them by hand.",
  set: [
    {
      id: "clavicle", name: "Clavicle", also: ["collarbone"],
      says: "The collarbone. It’s the only bone that ties the arm to the trunk, and one of the bones people break most.",
      parts: [
        { id: "clavicle sternal", name: "Sternal end", also: ["sternal end of the clavicle", "medial end"], job: "The rounded end, which meets the breastbone", on: "extended", later: true },
        { id: "clavicle acromial", name: "Acromial end", also: ["acromial end of the clavicle", "lateral end"], job: "The flat end, which meets the shoulder blade", on: "extended", later: true },
      ],
    },
    {
      id: "scapula", name: "Scapula", also: ["shoulder blade", "scapular"],
      says: "The shoulder blade. Muscles hold it against the ribs, and it slides over them so your arm can reach further.",
      parts: [
        { id: "scapula glenoid", name: "Glenoid cavity", also: ["glenoid", "glenoid fossa"], job: "The shoulder socket, where the ball of the humerus sits" },
        { id: "scapula acromion", name: "Acromion", also: ["acromion process"], job: "The point of the shoulder, which meets the clavicle" },
        { id: "scapula coracoid", name: "Coracoid process", also: ["coracoid"], job: "A hook at the front of the shoulder, where part of the biceps starts", on: "standard" },
        { id: "scapula spine", name: "Spine of the scapula", also: ["scapular spine", "spine", "scapula spine"], job: "A ridge you can feel across the back of the shoulder", on: "standard" },
        { id: "scapula inferior", name: "Inferior angle", also: ["inferior angle of the scapula"], job: "The bottom corner, which swings outward when you raise your arm", on: "extended", later: true },
        { id: "scapula subscapular", name: "Subscapular fossa", also: [], job: "The hollow on the side of the ribs, filled by a rotator cuff muscle", on: "extended", later: true },
        { id: "scapula supraspinous", name: "Supraspinous fossa", also: [], job: "The hollow above the ridge on the back, filled by a rotator cuff muscle", on: "extended", later: true },
        { id: "scapula infraspinous", name: "Infraspinous fossa", also: [], job: "The hollow below the ridge on the back, filled by a rotator cuff muscle", on: "extended", later: true },
      ],
      check: { ask: "The shoulder socket is shallow. What does that mean for the joint?", choices: ["It moves a lot, but slips out more easily", "It’s very steady, but moves less", "It moves a lot, and can’t slip out"], right: "Right! The shoulder trades some safety for movement, and it’s the big joint that slips out most often.", clue: "Think of a golf ball on a tee." },
    },
    {
      id: "humerus", name: "Humerus", also: ["upper arm"],
      says: "The one bone of the upper arm. The ball at the top is for the shoulder, and the two knobs at the bottom are for the elbow.",
      parts: [
        { id: "humerus head", name: "Head of the humerus", also: ["head", "humeral head", "humerus head"], job: "A smooth ball that turns in the shoulder socket" },
        { id: "humerus greater", name: "Greater tubercle", also: ["greater tubercle of the humerus", "greater tuberosity"], job: "The bump on the outer side of the shoulder, where rotator cuff muscles attach", on: "standard" },
        { id: "humerus lesser", name: "Lesser tubercle", also: ["lesser tubercle of the humerus", "lesser tuberosity"], job: "The smaller bump at the front of the shoulder, where one rotator cuff muscle attaches", on: "extended", later: true },
        { id: "humerus deltoid", name: "Deltoid tuberosity", also: ["deltoid tubercle"], job: "A rough patch halfway down the bone, where the deltoid pulls", on: "standard" },
        { id: "humerus trochlea", name: "Trochlea", also: ["trochlea of the humerus"], job: "A spool shape that the ulna turns around", on: "standard" },
        { id: "humerus capitulum", name: "Capitulum", also: ["capitulum of the humerus", "capitellum"], job: "A small round knob that meets the top of the radius", on: "standard" },
        { id: "humerus medial", name: "Medial epicondyle", also: ["medial epicondyle of the humerus"], job: "The inner bump of the elbow, where muscles that bend the wrist start", on: "standard" },
        { id: "humerus lateral", name: "Lateral epicondyle", also: ["lateral epicondyle of the humerus"], job: "The outer bump of the elbow, where muscles that bend the hand back start", on: "standard" },
        { id: "humerus fossa", name: "Olecranon fossa", also: [], job: "The hollow that takes the tip of the ulna when the elbow is straight", on: "extended", later: true },
      ],
      easier: { uses: ["clavicle"], ask: "What does the ball at the top of the humerus fit into?", choices: ["The shoulder socket", "The elbow", "The collarbone"], right: "Right! The ball turns in the shoulder socket, so your arm can swing in almost every direction.", clue: "Which joint is at the top of the arm?" },
      check: { uses: ["humerus trochlea", "humerus capitulum", "humerus head", "ulna"], ask: "You bend your elbow. Which part of the humerus does the ulna turn around?", choices: ["The trochlea", "The capitulum", "The head"], right: "Right! The ulna grips the trochlea and swings round it, like a hinge.", clue: "Look for the part shaped like a spool." },
    },
    {
      id: "radius", name: "Radius", also: ["radial"],
      says: "The forearm bone on the thumb side. It rolls over the ulna when you turn your palm down.",
      parts: [
        { id: "radius head", name: "Head of the radius", also: ["head", "radial head", "radius head"], job: "A flat, round top that spins when you turn your palm over", on: "standard" },
        { id: "radius tuberosity", name: "Radial tuberosity", also: ["tuberosity of the radius", "radius tuberosity"], job: "The bump where the biceps pulls to bend the elbow", on: "standard" },
        { id: "radius styloid", name: "Styloid process of the radius", also: ["styloid process", "radial styloid", "radial styloid process"], job: "The tip of the bone on the thumb side of the wrist", on: "extended", later: true },
      ],
      check: { uses: ["ulna"], ask: "Turn your palm down, then up again. Which forearm bone rolls over the other?", choices: ["The radius", "The ulna", "Neither one"], right: "Right! The round head of the radius spins in place, and its lower end swings over the ulna.", clue: "One of them has a round top that’s made for spinning." },
    },
    {
      id: "ulna", name: "Ulna", also: ["ulnar"],
      says: "The forearm bone on the little finger side. Its deep notch makes the hinge of the elbow.",
      parts: [
        { id: "ulna olecranon", name: "Olecranon", also: ["olecranon process"], job: "The point of the elbow, where the triceps pulls" },
        { id: "ulna notch", name: "Trochlear notch", also: ["semilunar notch"], job: "A deep curve that grips the humerus, like a wrench", on: "standard" },
        { id: "ulna coronoid", name: "Coronoid process", also: ["coronoid"], job: "The front lip of the elbow’s notch, where the brachialis pulls", on: "extended", later: true },
        { id: "ulna styloid", name: "Styloid process of the ulna", also: ["styloid process", "ulnar styloid", "ulnar styloid process"], job: "The small tip on the little finger side of the wrist", on: "extended", later: true },
      ],
      easier: { uses: ["ulna olecranon", "humerus head", "scapula acromion"], ask: "Rest your elbow on a table. What are you leaning on?", choices: ["The olecranon", "The head of the humerus", "The acromion"], right: "Right! It’s the end of the ulna, with only skin over it.", clue: "It’s the point of the elbow, and it’s on the ulna." },
      check: { uses: ["ulna olecranon", "radius head", "humerus medial"], ask: "Rest your elbow on a table. What are you leaning on?", choices: ["The olecranon", "The head of the radius", "The medial epicondyle"], right: "Right! It’s the end of the ulna, with only skin over it.", clue: "It’s the point of the elbow, and it’s on the ulna." },
    },
    {
      id: "carpals", name: "Carpals", also: ["carpal", "carpal bones", "wrist"], many: true,
      says: "Eight small wrist bones in two rows. They slide a little on each other, so the wrist can bend in many directions.",
      parts: [
        { id: "carpals scaphoid", name: "Scaphoid", also: [], job: "In the row nearest the forearm, on the thumb side. It’s the wrist bone people break most", bone: true, on: "extended", later: true },
        { id: "carpals lunate", name: "Lunate", also: [], job: "Shaped like a half moon, in the middle of the row nearest the forearm", bone: true, on: "extended", later: true },
        { id: "carpals triquetrum", name: "Triquetrum", also: ["triquetral"], job: "Three-sided, on the little finger side of the row nearest the forearm", bone: true, on: "extended", later: true },
        { id: "carpals pisiform", name: "Pisiform", also: [], job: "The size of a pea. It sits on the palm side of the wrist, inside a tendon", bone: true, on: "extended", later: true },
        { id: "carpals trapezium", name: "Trapezium", also: [], job: "At the base of the thumb, with a saddle-shaped joint that lets the thumb reach across the palm", bone: true, on: "extended", later: true },
        { id: "carpals trapezoid", name: "Trapezoid", also: [], job: "A small wedge at the base of the index finger", bone: true, on: "extended", later: true },
        { id: "carpals capitate", name: "Capitate", also: [], job: "The biggest wrist bone, in the middle, at the base of the middle finger", bone: true, on: "extended", later: true },
        { id: "carpals hamate", name: "Hamate", also: [], job: "At the base of the ring and little fingers, with a hook that sticks out toward the palm", bone: true, on: "extended", later: true },
      ],
    },
    {
      id: "metacarpals", name: "Metacarpals", also: ["metacarpal", "metacarpal bones", "palm"], many: true,
      says: "Five bones in the palm, one for each finger and one for the thumb. Make a fist: your knuckles are their ends.",
      parts: [],
    },
    {
      id: "phalanges", name: "Phalanges", also: ["phalanx", "phalange", "phalanges of the hand", "finger", "fingers"], many: true,
      says: "The bones of the fingers. There are 14 in each hand.",
      parts: [],
      check: { ask: "Each finger has three phalanges. How many does the thumb have?", choices: ["Two", "Three", "Four"], right: "Right! Four fingers with three each, and two in the thumb, make 14.", clue: "Bend your thumb and count its joints. There are 14 phalanges in the hand." },
    },
  ],
});
