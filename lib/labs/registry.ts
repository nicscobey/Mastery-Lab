// The lab registry (docs/labs-dashboard-design.md, phase 1): every lab, in
// code. Labs are code, so there's no labs table; the database knows a lab
// only by its id (lab_attempts.lab_id).
//
// Students see available labs only, and may open every one of them (no
// per-class switch yet). Coming-soon labs are shown to teachers only.

import type { SubjectId } from "@/lib/school-year";
import { LESSONS } from "@/lib/lessons/catalog";
import type { LessonInfo } from "@/lib/lessons/types";
import { DISSECTIONS } from "./dissection/labs";
import { FIRST_VERSIONS } from "./first-versions";

export type LabStatus = "available" | "coming_soon";
export type LabMode = "guided" | "free_play";

export type LabInfo = {
  id: string;
  name: string;
  /** The class subject it belongs to (lib/school-year.ts SUBJECTS): the lab picker filters by it. */
  subject: SubjectId;
  unit: string;
  /** One sentence for the student catalog. */
  summary: string;
  /** The lab page's story-style intro. */
  story: string;
  /** For teachers: what's randomized, how it's scored. */
  teacherSummary: string;
  minutes: number;
  trials: string;
  modes: LabMode[];
  status: LabStatus;
  /** Coming soon, but a teacher can already preview it (never saved). */
  preview?: boolean;
  standards: string[];
  /** Extra words the search matches. */
  keywords: string[];
  /** "What you'll do", in order. */
  steps: string[];
  /** The card picture: a gradient and an emoji (no image files yet). */
  picture: { from: string; to: string; emoji: string };
  /** It works on a phone or a small window too. The others need a laptop's screen. */
  phone?: true;
  /** The start panel's words for guided mode, for a lab that isn't done with Salty. */
  guidedText?: string;
  /** Set when it's a lesson, not a lab (lib/lessons/catalog.ts). */
  lesson?: LessonInfo;
};

export const LABS: LabInfo[] = [
  {
    id: "titration",
    subject: "chemistry",
    name: "Acid–base titration",
    unit: "Acids & bases",
    summary: "Find the concentration of an unknown acid with a burette, an indicator and Salty.",
    story:
      "A bottle of hydrochloric acid has lost its label, and nobody knows how strong it is. With Salty as your lab partner, you'll titrate it against sodium hydroxide of known concentration and work out exactly what's in the bottle.",
    teacherSummary:
      "Each attempt gets its own unknown HCl concentration (0.080–0.120 M), chosen and kept by the server. Guided mode is scored out of 100 for technique, readings, results and calculations, with a plain-language reason for every point lost. Free play isn't scored.",
    minutes: 40,
    trials: "a rough trial and three accurate trials",
    modes: ["guided", "free_play"],
    status: "available",
    standards: ["HS-PS1-7", "AP Chemistry 4.8"],
    keywords: ["titration", "burette", "indicator", "phenolphthalein", "neutralization", "HCl", "NaOH", "concentration", "molarity"],
    steps: [
      "Put on your goggles and set up the burette with 0.100 M sodium hydroxide.",
      "Pipette 25.00 mL of the unknown acid into a flask and add an indicator.",
      "Do a quick rough trial to find roughly where the endpoint is.",
      "Do three careful trials, reading the burette to the nearest 0.05 mL.",
      "Average the titres that agree and calculate the acid's concentration.",
    ],
    picture: { from: "from-brand-600", to: "to-fuchsia-500", emoji: "🧪" },
  },
  {
    id: "density",
    subject: "chemistry",
    name: "Density of an unknown metal",
    unit: "Matter & measurement",
    summary: "Mass three pieces of an unlabeled metal, measure their volumes by water displacement, and find out what it is.",
    story:
      "Salty found a box of shiny metal pieces in the stockroom with no label. Measure their density and find out what metal they are.",
    teacherSummary:
      "Each attempt gets one of five metals (aluminum, zinc, iron, copper, lead) and three samples of different sizes, chosen and kept by the server: students see the metal only once they hand in. Guided mode is scored out of 100 for technique, readings, results and calculations, with a plain-language reason for every point lost. Free play isn't scored.",
    minutes: 30,
    trials: "three samples",
    modes: ["guided", "free_play"],
    status: "coming_soon",
    preview: true,
    standards: ["HS-PS1-3"],
    keywords: ["density", "mass", "volume", "balance", "graduated cylinder", "displacement", "metal", "significant figures", "percent error"],
    steps: [
      "Put on your goggles, then tare the balance with the weigh boat.",
      "Mass each of the three samples, dry, to 0.01 g.",
      "Read the water in the graduated cylinder at eye level, slide a sample in, and read it again.",
      "Pour out, dry the sample and refill before the next one.",
      "Work out each density, average them, and name the metal.",
    ],
    picture: { from: "from-amber-500", to: "to-slate-500", emoji: "⚖️" },
  },
  ...DISSECTIONS,
  {
    id: "unlabeled-jar",
    subject: "chemistry",
    name: "The unlabeled jar",
    unit: "Reactions",
    summary: "Six white powders, one jar with no label. Choose your tests, rule powders out, and prove which one is left.",
    story:
      "A jar of white powder has lost its label. It could be any of six substances. You choose which tests to do, and in what order. Before each one, say what every substance would do. Then do the test, write down what you saw, and cross out what the jar can't be, until there's one left and you can prove it.",
    teacherSummary:
      "An investigation: students plan their own path, and four of the six tests are enough. Each attempt gets its own jar, chosen by the server. A student's first is always sodium carbonate or sodium hydrogen carbonate, which only the mass of the gas can tell apart, and a redo is a jar they haven't had. Worth 10 points: 8 are scored for you (predictions 5, ruling out with evidence 2, naming it 1), and you read the written proof for the other 2. The score goes in Grades once you've read it.",
    minutes: 35,
    trials: "up to six tests, four are enough",
    modes: ["guided"],
    status: "available",
    phone: true,
    guidedText: "Plan your own tests at the bench, with a notebook beside it. Your teacher reads your proof at the end.",
    standards: ["HS-PS1-2", "HS-PS1-7"],
    keywords: ["investigation", "unknown", "mystery", "white powder", "evidence", "carbonate", "flame test", "precipitate", "solubility", "conductivity", "indicator", "acid", "carbon dioxide", "conservation of matter"],
    steps: [
      "Pick a test, and predict what each substance would do.",
      "Do the test yourself at the bench, and write down what you saw.",
      "Cross out every substance that doesn't fit, and say which test shows it.",
      "Choose the next test. The first four are free; each one after that costs a point.",
      "When one substance is left, write your proof for your teacher.",
    ],
    picture: { from: "from-brand-700", to: "to-slate-400", emoji: "🫙" },
  },
  ...FIRST_VERSIONS,
  {
    id: "boyles-law",
    subject: "chemistry",
    name: "Boyle's law",
    unit: "Gases",
    summary: "Squeeze a trapped gas and find how its pressure depends on its volume.",
    story: "",
    teacherSummary: "Planned: pressure–volume data with a syringe and a pressure sensor, graphed and fitted.",
    minutes: 30,
    trials: "several readings",
    modes: ["guided", "free_play"],
    status: "coming_soon",
    standards: ["HS-PS3-2"],
    keywords: ["pressure", "volume", "gas", "syringe"],
    steps: [],
    picture: { from: "from-sky-500", to: "to-cyan-400", emoji: "🎈" },
  },
  {
    id: "calorimetry",
    subject: "chemistry",
    name: "Heat of neutralization",
    unit: "Energy",
    summary: "Mix an acid and a base in a coffee-cup calorimeter and measure the heat given out.",
    story: "",
    teacherSummary: "Planned: temperature–time data, extrapolation to the moment of mixing, and ΔH per mole of water.",
    minutes: 35,
    trials: "three runs",
    modes: ["guided", "free_play"],
    status: "coming_soon",
    standards: ["HS-PS1-4"],
    keywords: ["calorimeter", "enthalpy", "temperature", "heat"],
    steps: [],
    picture: { from: "from-amber-500", to: "to-rose-500", emoji: "🌡️" },
  },
];

/** A lab or a lesson by its id. LABS itself holds only labs. */
export function getLab(id: string): LabInfo | undefined {
  return LABS.find((lab) => lab.id === id) ?? LESSONS.find((lesson) => lesson.id === id);
}

/**
 * The lab picker's list for a class (phase 7, decision 9): labs of the
 * class's subject, or every lab with "Show all labs". Available labs first,
 * then coming soon (shown greyed out), each in catalog order.
 */
export function labsForPicker(subject: string, showAll: boolean, labs: LabInfo[] = LABS): LabInfo[] {
  const shown = showAll ? labs : labs.filter((lab) => lab.subject === subject);
  return [...shown.filter((l) => l.status === "available"), ...shown.filter((l) => l.status !== "available")];
}

/** "From STEMwise · 40 min". */
export const labSourceLine = (lab: Pick<LabInfo, "minutes">) => `From STEMwise · ${lab.minutes} min`;

/** A lab's page; `assignment` opens it for one of the student's lab assignments. */
export const labPageHref = (id: string, assignment?: string | null) =>
  assignment ? `/labs/${id}?assignment=${assignment}` : `/labs/${id}`;

/** The lab itself (full screen), opened in a mode. `startNew` abandons the attempt in progress in that mode when the student enters. */
export function labRunHref(
  id: string,
  mode: LabMode,
  options: { startNew?: boolean; preview?: boolean; assignment?: string | null; /** Whose page the link is on, for the check of who is signed in. */ me?: string; /** A Preview from this class, with its settings. */ courseId?: string } = {},
): string {
  const q = new URLSearchParams({ mode: mode === "guided" ? "guided" : "free" });
  if (options.startNew) q.set("new", "1");
  if (options.preview) q.set("preview", "1");
  if (options.preview && options.courseId) q.set("class", options.courseId);
  // An assigned lab is always guided (phase 7, decision 2).
  if (options.assignment && mode === "guided") q.set("assignment", options.assignment);
  if (options.me) q.set("for", options.me);
  return `/labs/${id}/lab?${q}`;
}

export const reportHref = (labId: string, attemptId: string) => `/labs/${labId}/attempts/${attemptId}`;

export const MODE_NAMES: Record<LabMode, string> = { guided: "Guided", free_play: "Free play" };
