// What the anatomy demo teaches: each part's name and job in plain words, for
// high school. `key` is the part's name in the model file (convert.mjs).

export type Sys = "bone" | "muscle" | "heart" | "lungs" | "gut" | "urinary" | "nerve" | "other" | "skin" | "spot";
export const SYSTEMS: { id: Sys; name: string; color: string }[] = [
  { id: "muscle", name: "Muscles", color: "#e0604f" },
  { id: "bone", name: "Skeleton", color: "#efe4c8" },
  { id: "heart", name: "Heart and vessels", color: "#ff3d4f" },
  { id: "lungs", name: "Breathing", color: "#ff9fb4" },
  { id: "gut", name: "Digestion", color: "#f2a65a" },
  { id: "urinary", name: "Urinary", color: "#c98bff" },
  { id: "nerve", name: "Brain and nerves", color: "#ffd84d" },
  { id: "other", name: "Lymph and glands", color: "#7fd0a0" },
];
export const colorOf = (s: Sys) => SYSTEMS.find((x) => x.id === s)?.color ?? "#5fdcff";

export type Info = { name: string; job: string; also?: string[] };
export const INFO: Record<string, Info> = {
  brain: { name: "Brain", job: "Controls the body: it takes in what you sense, decides, and sends signals out along nerves." },
  spinalcord: { name: "Spinal cord", job: "Carries signals between the brain and the rest of the body, inside the backbone." },
  heart: { name: "Heart", job: "Pumps blood to the lungs to pick up oxygen, then out to the whole body." },
  lungs: { name: "Lungs", job: "Move oxygen from the air into the blood, and carbon dioxide out of it.", also: ["lung"] },
  trachea: { name: "Trachea", job: "The windpipe: carries air between the throat and the lungs. Rings of cartilage hold it open.", also: ["windpipe"] },
  diaphragm: { name: "Diaphragm", job: "The main breathing muscle. When it pulls down, the lungs fill." },
  esophagus: { name: "Esophagus", job: "Pushes swallowed food from the throat down to the stomach." },
  stomach: { name: "Stomach", job: "Churns food with acid and enzymes, which starts breaking down protein." },
  liver: { name: "Liver", job: "Makes bile, stores sugar, and clears poisons from the blood." },
  gallbladder: { name: "Gallbladder", job: "Stores bile from the liver and squeezes it into the small intestine when you eat fat.", also: ["gall bladder"] },
  pancreas: { name: "Pancreas", job: "Makes enzymes that digest food, and insulin, which controls blood sugar." },
  smallintestine: { name: "Small intestine", job: "Finishes digestion and takes nutrients into the blood.", also: ["small bowel"] },
  largeintestine: { name: "Large intestine", job: "Takes back water and salts from what's left of the food.", also: ["colon", "large bowel"] },
  spleen: { name: "Spleen", job: "Filters old red blood cells out of the blood and helps fight infection." },
  kidneys: { name: "Kidneys", job: "Filter the blood. Waste and extra water leave as urine.", also: ["kidney"] },
  bladder: { name: "Bladder", job: "Stores urine until it leaves the body.", also: ["urinary bladder"] },
  skull: { name: "Skull", job: "Protects the brain and shapes the face.", also: ["cranium"] },
  mandible: { name: "Mandible", job: "The lower jaw: the one bone of the skull that moves, for chewing and talking.", also: ["jaw", "jawbone"] },
  clavicle: { name: "Clavicle", job: "The collarbone: holds the shoulder out to the side.", also: ["collarbone"] },
  scapula: { name: "Scapula", job: "The shoulder blade: the arm hangs from its shallow socket.", also: ["shoulder blade"] },
  sternum: { name: "Sternum", job: "The breastbone: the ribs meet it in front of the heart.", also: ["breastbone"] },
  ribs: { name: "Ribs", job: "Twelve pairs that guard the heart and lungs, and swing up when you breathe in.", also: ["rib"] },
  spine: { name: "Vertebral column", job: "The backbone: holds the body up and protects the spinal cord.", also: ["spine", "backbone", "vertebrae"] },
  humerus: { name: "Humerus", job: "The upper arm bone, from the shoulder to the elbow." },
  radius: { name: "Radius", job: "The forearm bone on the thumb side. It rolls over the ulna when you turn your palm down." },
  ulna: { name: "Ulna", job: "The forearm bone on the little finger side. Its end is the point of the elbow." },
  hand: { name: "Hand bones", job: "Twenty-seven bones: 8 carpals in the wrist, 5 metacarpals and 14 phalanges.", also: ["carpals", "metacarpals", "phalanges"] },
  pelvis: { name: "Hip bone", job: "Carries the body's weight to the legs, and holds the hip sockets.", also: ["pelvis", "hip"] },
  sacrum: { name: "Sacrum", job: "Five vertebrae joined into one, between the hip bones." },
  femur: { name: "Femur", job: "The thigh bone: the longest and strongest bone in the body.", also: ["thigh bone", "thighbone"] },
  patella: { name: "Patella", job: "The kneecap: protects the knee and gives the thigh muscle a better pull.", also: ["kneecap"] },
  tibia: { name: "Tibia", job: "The shin bone: carries nearly all the weight below the knee.", also: ["shin bone", "shinbone"] },
  fibula: { name: "Fibula", job: "The thin bone on the outside of the lower leg. It steadies the ankle." },
  foot: { name: "Foot bones", job: "Twenty-six bones in arches that spring when you walk.", also: ["tarsals", "metatarsals", "phalanges"] },
  deltoid: { name: "Deltoid", job: "Caps the shoulder. Lifts the arm out to the side." },
  pectoralis: { name: "Pectoralis major", job: "The big chest muscle. Pulls the arm across the body, as in a push-up.", also: ["pec", "pecs", "pectoral"] },
  biceps: { name: "Biceps brachii", job: "Bends the elbow and turns the palm up.", also: ["biceps", "bicep"] },
  triceps: { name: "Triceps brachii", job: "Straightens the elbow. It works against the biceps.", also: ["triceps", "tricep"] },
  abdominals: { name: "Rectus abdominis", job: "The “six-pack”: bends the trunk forward.", also: ["abs", "abdominals"] },
  oblique: { name: "External oblique", job: "Twists and bends the trunk to the side.", also: ["oblique", "obliques"] },
  trapezius: { name: "Trapezius", job: "Shrugs the shoulders and steadies the shoulder blade.", also: ["traps"] },
  latissimus: { name: "Latissimus dorsi", job: "The widest back muscle. Pulls the arm down, as in a pull-up.", also: ["lats", "lat"] },
  gluteus: { name: "Gluteus maximus", job: "Drives the hip straight: climbing stairs, standing up.", also: ["glutes", "gluteus"] },
  quadriceps: { name: "Quadriceps", job: "Four muscles in front of the thigh that straighten the knee.", also: ["quads", "quad", "quadriceps femoris"] },
  hamstrings: { name: "Hamstrings", job: "Three muscles behind the thigh that bend the knee.", also: ["hamstring"] },
  calf: { name: "Gastrocnemius", job: "The calf muscle. Lifts the heel when you push off to walk or jump.", also: ["calf", "calf muscle"] },
  shin: { name: "Tibialis anterior", job: "Runs beside the shin. Lifts the front of the foot." },
};

/** The organs of "Put it together", a tray at a time. */
export const TRAYS: string[][] = [
  ["heart", "lungs", "liver"],
  ["stomach", "kidneys", "brain"],
  ["smallintestine", "largeintestine", "bladder"],
];
/** Said when an organ is let go in the wrong place. */
export const HINTS: Record<string, string> = {
  heart: "The heart sits behind the breastbone, between the lungs, a little to the body's left.",
  lungs: "The lungs fill the rib cage, one on each side of the heart.",
  liver: "The liver tucks under the ribs on the body's right, just below the lungs.",
  stomach: "The stomach is under the ribs on the body's left, just below the diaphragm.",
  kidneys: "The kidneys lie against the back, one on each side of the spine, about level with the lowest ribs.",
  brain: "The brain fills the top of the skull.",
  smallintestine: "The small intestine is coiled up in the middle of the belly.",
  largeintestine: "The large intestine frames the small intestine, up one side, across and down the other.",
  bladder: "The bladder sits low, in the bowl of the hip bones.",
};

/** The pins of "Name it", with a clue for a second try. */
export const PINS: { key: string; sys: Sys; clue: string }[] = [
  { key: "femur", sys: "bone", clue: "It's the longest bone in the body." },
  { key: "liver", sys: "gut", clue: "It makes bile." },
  { key: "scapula", sys: "bone", clue: "Everyone calls it the shoulder blade." },
  { key: "trachea", sys: "lungs", clue: "Air goes down it to the lungs." },
  { key: "kidneys", sys: "urinary", clue: "They filter the blood." },
  { key: "deltoid", sys: "muscle", clue: "It lifts the arm out to the side." },
];
const plain = (s: string) => s.toLowerCase().replace(/^(the|left|right)\s+/g, "").replace(/[^a-z]/g, "");
function slips(a: string, b: string) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let was = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const next = Math.min(d[j] + 1, d[j - 1] + 1, was + (a[i - 1] === b[j - 1] ? 0 : 1));
      was = d[j];
      d[j] = next;
    }
  }
  return d[b.length];
}
/** Right, right but misspelled, or not it. A real name for another part is never "misspelled". */
export function judge(key: string, typed: string): "right" | "spelling" | "wrong" {
  const names = (k: string) => [INFO[k].name, ...(INFO[k].also ?? [])];
  return near(typed, names(key), Object.keys(INFO).filter((k) => k !== key).flatMap(names));
}
export function near(typed: string, mine: string[], others: string[]): "right" | "spelling" | "wrong" {
  const t = plain(typed), names = mine.map(plain);
  if (!t) return "wrong";
  if (names.includes(t)) return "right";
  if (others.map(plain).includes(t)) return "wrong";
  return names.some((n) => slips(t, n) <= (n.length > 6 ? 2 : 1)) ? "spelling" : "wrong";
}

/** Typical numbers for a healthy teenager, rounded so they multiply out: mL left in the ventricle, mL when full, beats a minute. */
export const EFFORT = [
  { id: "rest", name: "Resting", rate: 70, full: 120, left: 50 },
  { id: "walk", name: "Walking fast", rate: 110, full: 130, left: 40 },
  { id: "run", name: "Running", rate: 170, full: 140, left: 30 },
] as const;
export type Effort = (typeof EFFORT)[number];
export const strokeOf = (e: Effort) => e.full - e.left;
export const outputOf = (e: Effort) => (e.rate * strokeOf(e)) / 1000;

/** One beat in three parts, as fractions of the beat at rest. */
export const PHASES = [
  { id: "fill", name: "Relax and fill", upTo: 0.5, says: "The whole heart relaxes. Blood runs from the atria down into the ventricles.", valves: "Valves between atria and ventricles: open. Valves out to the arteries: shut." },
  { id: "atria", name: "Atria squeeze", upTo: 0.62, says: "The two small upper chambers squeeze and top up the ventricles.", valves: "Valves between atria and ventricles: open. Valves out to the arteries: shut." },
  { id: "ventricles", name: "Ventricles squeeze", upTo: 1, says: "The ventricles squeeze. The right one sends blood to the lungs, the left one to the body.", valves: "Valves between atria and ventricles: shut (the “lub”). Valves out to the arteries: open. They snap shut at the end (the “dub”)." },
] as const;
export const phaseAt = (t: number) => PHASES.findIndex((p) => t < p.upTo);
/** How hard each chamber is squeezing, 0 to 1, at `t` of the way through a beat. */
export function squeeze(t: number) {
  const bump = (a: number, b: number) => (t <= a || t >= b ? 0 : Math.sin((Math.PI * (t - a)) / (b - a)));
  return { atria: bump(0.48, 0.66), ventricles: t < 0.62 ? 1 - ease(Math.min(1, t / 0.4)) : ease((t - 0.62) / 0.34) };
}
const ease = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
/** mL in the left ventricle at `t`: emptied in the last part, filled through the first two. */
export const volumeAt = (e: Effort, t: number) => e.left + strokeOf(e) * (1 - squeeze(t).ventricles);
