import { boneSet } from "../bones";
import { PLACED } from "../placed";
import { wholeTrunk } from "../whole-arm";

// The spine and the chest, set up like the arm (arm-bones.ts). The models
// have every part marked (demo/anatomy/trunk-bones.mjs).

export const TRUNK_BONES = boneSet({
  id: "trunk-bones", name: "The spine and chest bones", file: "trunk-bones", tag: 60, scale: 0.5 / 1000, on: wholeTrunk(PLACED.male), over: ["abs"], wide: 190, long: 360,
  hello: "These are the bones of the spine and the chest, right where they sit in the body. Pick one up.",
  bottom: "You’ve picked up every bone. Pick up any of them again, practice, or go on.",
  note: "The bones come from BodyParts3D, and one sacrum and coccyx from the HuBMAP Human Reference Atlas. The cartilage of ribs 8 to 10 is drawn. The key parts are marked by hand.",
  set: [
    {
      id: "cervical", name: "Cervical vertebrae", also: ["cervical", "cervical vertebra", "neck"], many: true,
      says: "Seven small bones in the neck. The top two don’t look like the rest, because they carry and turn your head.",
      parts: [
        { id: "cervical atlas", name: "Atlas", also: ["C1"], job: "The ring at the very top, which holds up the skull and lets you nod", bone: true, on: "standard" },
        { id: "cervical axis", name: "Axis", also: ["C2"], job: "The second bone down, which the ring above it turns on", bone: true, on: "standard" },
        { id: "cervical dens", name: "Dens", also: ["odontoid process", "odontoid"], job: "A peg that sticks up through the ring above, so your head can turn around it", on: "standard" },
      ],
      easier: { ask: "How many bones are in your neck?", choices: ["Seven", "Five", "Twelve"], right: "Right! Almost every mammal has seven, even a giraffe.", clue: "Count them, from the skull down to the first ribs." },
      check: { uses: ["cervical atlas", "cervical axis"], ask: "You shake your head “no.” Where does most of that turning happen?", choices: ["Between the atlas and the axis", "Between the skull and the atlas", "Between the lowest neck bone and the chest"], right: "Right! The atlas turns around the peg of the axis. Nodding “yes” happens one joint higher, at the skull.", clue: "Look for the peg. What turns around it?" },
    },
    {
      id: "thoracic", name: "Thoracic vertebrae", also: ["thoracic", "thoracic vertebra", "upper back"], many: true,
      says: "Twelve bones in the upper and middle back. Many have a long point that slants down over the next one.",
      parts: [],
      check: { ask: "What do the thoracic vertebrae do that no other vertebrae do?", choices: ["They hold the ribs", "They carry the skull", "They join the hip bones"], right: "Right! Twelve thoracic vertebrae, and twelve pairs of ribs.", clue: "Look at what’s attached to them on both sides." },
    },
    {
      id: "lumbar", name: "Lumbar vertebrae", also: ["lumbar", "lumbar vertebra", "lower back"], many: true,
      says: "Five bones in the lower back, the biggest of all the vertebrae. The key parts are marked on the middle one. Almost every vertebra has them.",
      parts: [
        { id: "lumbar body", name: "Body of a vertebra", also: ["body", "vertebral body", "vertebra body", "centrum"], job: "The thick, round front part, which carries your weight" },
        { id: "lumbar foramen", name: "Vertebral foramen", also: [], job: "The hole in the middle, which the spinal cord or its nerves run through" },
        { id: "lumbar spinous", name: "Spinous process", also: [], job: "The part that points back, which you feel as a bump down the middle of your back" },
        { id: "lumbar transverse", name: "Transverse process", also: ["transverse processes"], job: "A wing on each side, where back muscles attach", on: "standard" },
        { id: "lumbar disc", name: "Intervertebral disc", also: ["disc", "disk", "intervertebral disk", "spinal disc", "spinal disk"], job: "A tough pad between two vertebrae, which cushions them and lets the spine bend" },
      ],
      check: { ask: "Why are the lumbar vertebrae bigger than the ones in your neck?", choices: ["They carry much more of your weight", "They have to turn further", "They hold the ribs"], right: "Right! Each vertebra carries everything above it, so they get bigger on the way down.", clue: "What does each one have sitting on top of it?" },
    },
    {
      id: "sacrum", name: "Sacrum", also: [],
      says: "Five vertebrae that grew together into one bone. It fits between the two hip bones and passes your weight to them.",
      parts: [{ id: "sacrum promontory", name: "Sacral promontory", also: ["promontory"], job: "The front lip at the top, which marks the way into the pelvis", on: "extended", later: true }],
    },
    {
      id: "coccyx", name: "Coccyx", also: ["tailbone", "tail"],
      says: "The tailbone. It’s usually four tiny vertebrae, and some of them are often joined.",
      parts: [],
    },
    {
      id: "sternum", name: "Sternum", also: ["breastbone", "breast"],
      says: "The breastbone. It guards the heart, and the ribs tie into it through cartilage. It’s where you push for CPR.",
      parts: [
        { id: "sternum manubrium", name: "Manubrium", also: [], job: "The wide top piece, which meets the clavicles and the first pair of ribs", on: "standard" },
        { id: "sternum body", name: "Body of the sternum", also: ["body", "sternal body", "sternum body"], job: "The long middle piece, in front of the heart", on: "standard" },
        { id: "sternum xiphoid", name: "Xiphoid process", also: ["xiphoid"], job: "The small tip at the bottom, which is cartilage in children and slowly turns to bone", on: "standard" },
      ],
    },
    {
      id: "ribs", name: "Ribs", also: ["rib", "rib cage", "ribcage"], many: true,
      says: "They curve from the spine around to the front, and guard the heart and lungs. They swing up and out when you breathe in.",
      parts: [
        { id: "ribs true", name: "True ribs", also: ["true rib", "true"], job: "Pairs 1 to 7, each tied to the sternum by its own cartilage" },
        { id: "ribs false", name: "False ribs", also: ["false rib", "false"], job: "Pairs 8 to 10, whose cartilage joins the cartilage of the rib above" },
        { id: "ribs floating", name: "Floating ribs", also: ["floating rib", "floating"], job: "Pairs 11 and 12, which don’t reach the front at all" },
        { id: "ribs cartilage", name: "Costal cartilage", also: ["rib cartilage"], job: "The bendy ends in front, which let the chest spread as you breathe", on: "extended", later: true },
      ],
      check: { ask: "Do men and women have a different number of ribs?", choices: ["No, nearly everyone has 12 pairs", "Yes, women have one more pair", "Yes, men have one more pair"], right: "Right! It’s 12 pairs for both. A few people are born with an extra rib, or one missing.", clue: "Switch between the two bodies and count." },
    },
  ],
});
