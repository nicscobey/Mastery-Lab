import { boneSet } from "../bones";
import { PLACED } from "../placed";
import { wholeHead } from "../whole-arm";

// The skull, set up like the arm (arm-bones.ts). The models have every part
// marked (demo/anatomy/skull-bones.mjs).

export const SKULL_BONES = boneSet({
  id: "skull-bones", name: "The skull bones", file: "skull-bones", tag: 40, scale: 1.2 / 1000, on: wholeHead(PLACED.male), over: [], wide: 110, long: 130,
  hello: "This is the skull, right where it sits in the head. It’s a puzzle of bones that fit edge to edge. Pick one up.",
  bottom: "You’ve picked up every bone. Pick up any of them again, practice, or go on.",
  note: "The bones come from BodyParts3D. The key parts are marked on them by hand.",
  set: [
    {
      id: "frontal", name: "Frontal bone", also: ["frontal", "forehead"],
      says: "The forehead, and the roof over both eyes. In a baby it’s two halves, which grow together.",
      parts: [
        { id: "frontal coronal", name: "Coronal suture", also: ["coronal"], job: "The seam across the top of the head, where the forehead bone meets the two parietal bones", on: "standard" },
        { id: "frontal socket", name: "Eye socket", also: ["orbit", "eye sockets", "orbits"], job: "The hollow that holds the eye. Several bones build it, and this one makes the roof" },
        { id: "frontal sinus", name: "Frontal sinus", also: ["frontal sinuses"], job: "An air space inside the bone, behind the marked patch above the nose", on: "standard" },
      ],
      check: { ask: "A baby’s skull bones aren’t locked together yet. Why does that help?", choices: ["The skull can be squeezed at birth, and the brain has room to grow", "The baby can hear better", "The baby’s head weighs less"], right: "Right! There are soft gaps between the bones. They close as the baby grows, and only the seams are left.", clue: "What grows very fast in a baby’s head?" },
    },
    {
      id: "parietal", from: [0.35, 0.6, -0.8], name: "Parietal bones", also: ["parietal"], many: true,
      says: "One on each side. Together they make most of the roof of the skull.",
      parts: [{ id: "parietal sagittal", name: "Sagittal suture", also: ["sagittal"], job: "The seam down the middle of the top of the head, between the two parietal bones", on: "standard" }],
    },
    {
      id: "temporal", from: [1, -0.15, 0.45], name: "Temporal bones", also: ["temporal", "temple"], many: true,
      says: "One on each side, at the temple. The tiny bones you hear with are deep inside.",
      parts: [
        { id: "temporal squamous", name: "Squamous suture", also: ["squamous"], job: "The curved seam above the ear, where this bone meets the parietal bone", on: "standard" },
        { id: "temporal arch", name: "Zygomatic arch", also: ["cheek arch"], job: "The bridge of bone from the ear to the cheek. This bone makes the back half", on: "standard" },
        { id: "temporal mastoid", name: "Mastoid process", also: ["mastoid"], job: "The bump you feel behind your ear, where a big neck muscle attaches", on: "standard" },
        { id: "temporal canal", name: "Ear canal", also: ["external acoustic meatus", "external auditory meatus", "auditory canal", "ear hole", "external auditory canal", "acoustic meatus"], job: "The opening that lets sound in", on: "standard" },
        { id: "temporal styloid", name: "Styloid process", also: ["styloid"], job: "A thin spike that points down, where muscles of the tongue and throat attach", on: "extended", later: true },
      ],
      easier: { uses: ["parietal", "mandible"], ask: "The tiny bones you hear with sit deep inside one of the skull’s bones. Which one?", choices: ["The temporal bone", "The parietal bone", "The mandible"], right: "Right! There are three in each temporal bone, and they’re the smallest bones in your body.", clue: "Which bone has the opening of the ear in it?" },
      check: { uses: ["temporal mastoid", "temporal arch", "occipital condyles"], ask: "Put a finger behind your ear and turn your head. What bump do you feel?", choices: ["The mastoid process", "The zygomatic arch", "An occipital condyle"], right: "Right! It’s part of the temporal bone, and the muscle that turns your head pulls on it.", clue: "Find the bump that hangs down behind the ear canal." },
    },
    {
      id: "occipital", from: [0, -0.65, -0.75], name: "Occipital bone", also: ["occipital"],
      says: "The back and the base of the skull. The whole head sits on it, on top of the spine.",
      parts: [
        { id: "occipital foramen", name: "Foramen magnum", also: [], job: "The big hole in the base, where the spinal cord meets the brain" },
        { id: "occipital condyles", name: "Occipital condyles", also: ["occipital condyle", "condyles"], job: "Two smooth bumps that rest on the atlas, the top bone of the neck", on: "standard" },
        { id: "occipital lambdoid", name: "Lambdoid suture", also: ["lambdoid", "lambdoidal suture"], job: "The seam across the back of the head, shaped like an upside-down V", on: "standard" },
      ],
      check: { uses: ["occipital foramen"], ask: "Which part of the nervous system passes through the foramen magnum?", choices: ["The bottom of the brain, where it becomes the spinal cord", "The nerve to the eye", "The nerve to the ear"], right: "Right! It’s the only hole in the skull big enough for that.", clue: "Look at what lies right below it: the neck bones, with a hole down the middle." },
    },
    {
      id: "sphenoid", on: "standard", name: "Sphenoid bone", also: ["sphenoid"],
      says: "Shaped like a butterfly, and deep in the middle of the skull. It touches almost all the other bones there.",
      parts: [],
    },
    {
      id: "ethmoid", on: "standard", name: "Ethmoid bone", also: ["ethmoid"],
      says: "A light bone full of air spaces, between the eyes. The nerves you smell with pass through tiny holes in its top.",
      parts: [],
    },
    {
      id: "zygomatic", name: "Zygomatic bones", also: ["zygomatic", "cheek", "cheekbone", "cheekbones", "zygoma"], many: true,
      says: "The cheekbones. Each one also makes the outer side of an eye socket.",
      parts: [],
    },
    {
      id: "maxilla", name: "Maxilla", also: ["maxillae", "maxillary", "upper jaw"],
      says: "The upper jaw, made of two bones joined in the middle. It holds the upper teeth and most of the roof of the mouth.",
      parts: [{ id: "maxilla sinus", name: "Maxillary sinus", also: ["maxillary sinuses"], job: "An air space inside the bone, behind the marked patch below each eye. It can fill up when you have a cold", on: "standard" }],
    },
    {
      id: "nasal", on: "standard", name: "Nasal bones", also: ["nasal", "nose"], many: true,
      says: "Two small bones that make the bridge of the nose. Below them, your nose is cartilage.",
      parts: [],
      check: { ask: "Why doesn’t a skull have a nose that sticks out?", choices: ["Most of the nose is cartilage", "The nose is only skin", "The nose bones fall out as we get older"], right: "Right! Only the bridge is bone. Cartilage breaks down much sooner than bone.", clue: "Feel your own nose. Which part bends?" },
    },
    {
      id: "lacrimal", on: "standard", later: true, from: [0.75, 0.1, 0.65], name: "Lacrimal bones", also: ["lacrimal", "tear bone", "tear bones"], many: true,
      says: "Two thin bones, each about the size of a small fingernail, at the inner corners of the eye sockets. Tears drain past them into the nose.",
      parts: [],
    },
    {
      id: "palatine", on: "standard", later: true, from: [0.3, -0.5, -0.8], name: "Palatine bones", also: ["palatine"], many: true,
      says: "Two L-shaped bones behind the upper jaw. They make the back of the hard roof of the mouth.",
      parts: [],
    },
    {
      id: "vomer", on: "standard", later: true, from: [1, 0.1, 0.2], name: "Vomer", also: [],
      says: "A thin, flat bone in the middle of the nose. It makes the lower part of the wall between the two sides.",
      parts: [],
    },
    {
      id: "conchae", on: "standard", later: true, from: [0.7, 0, 0.7], name: "Inferior nasal conchae", also: ["inferior nasal concha", "nasal conchae", "nasal concha", "inferior conchae", "inferior concha", "inferior turbinates", "inferior turbinate"], many: true,
      says: "Two curled bones low on the side walls of the nose. They stir the air you breathe in, so it gets warm and damp.",
      parts: [],
    },
    {
      id: "mandible", name: "Mandible", also: ["lower jaw", "jaw", "jawbone"],
      says: "The lower jaw. It’s the only big bone of the skull that moves.",
      parts: [
        { id: "mandible condyle", name: "Mandibular condyle", also: ["condyle of the mandible", "condylar process", "head of the mandible"], job: "A rounded knob on each side that hinges on the temporal bone, just in front of the ear", on: "standard" },
        { id: "mandible coronoid", name: "Coronoid process of the mandible", also: ["coronoid process", "coronoid"], job: "The flat point in front of the hinge, where a strong chewing muscle pulls", on: "extended", later: true },
      ],
    },
    {
      id: "hyoid", on: "standard", later: true, from: [0.4, 0.5, 0.75], name: "Hyoid bone", also: ["hyoid"],
      says: "A small U-shaped bone in the front of the neck, below the jaw. The tongue is anchored to it.",
      parts: [],
      check: { ask: "What’s unusual about the hyoid?", choices: ["It isn’t joined to any other bone", "No muscles attach to it", "It’s made of cartilage"], right: "Right! Muscles and ligaments hold it in place, and it moves up when you swallow.", clue: "Look at what’s next to it in the neck." },
    },
  ],
});
