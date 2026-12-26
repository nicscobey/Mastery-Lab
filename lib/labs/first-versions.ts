import type { LabInfo } from "./registry";

// Labs built as first versions (docs/review/new-labs.md). They open only in a
// teacher's Preview: they don't save, score to the gradebook or have a
// database part yet, so students can't reach them in any build. When one is
// ready, it moves to its own loader with saving, as density's.

export const FIRST_VERSION_IDS = [
  "atomic-structure",
  "molecular-polarity",
  "mole-conversions",
  "balancing-equations",
  "ionic-equations",
  "activity-series",
  "stoichiometry",
  "gas-laws",
  "redox",
] as const;
export type FirstVersionId = (typeof FIRST_VERSION_IDS)[number];

export const isFirstVersion = (id: string): id is FirstVersionId => (FIRST_VERSION_IDS as readonly string[]).includes(id);

const shared = { subject: "chemistry", trials: "one run", modes: ["guided", "free_play"], status: "coming_soon", preview: true, story: "", steps: [] } satisfies Partial<LabInfo>;
const lab = (id: FirstVersionId, info: Omit<LabInfo, keyof typeof shared | "id">): LabInfo => ({ ...shared, id, ...info });

/** Their places in the catalog, in the order the units teach them. Minutes are guesses, not measured. */
export const FIRST_VERSIONS: LabInfo[] = [
  lab("atomic-structure", {
    name: "Atomic structure",
    unit: "Atoms",
    summary: "Build atoms and ions from protons, neutrons and electrons, and see what each particle decides.",
    teacherSummary: "First version. Students build atoms, read and write element notation, compare isotopes, work out an atomic mass and make ions.",
    minutes: 40,
    standards: ["HS-PS1-1"],
    keywords: ["atom", "proton", "neutron", "electron", "isotope", "ion", "atomic mass", "valence"],
    picture: { from: "from-indigo-500", to: "to-sky-400", emoji: "⚛️" },
  }),
  lab("molecular-polarity", {
    name: "Molecular shape, polarity and IMFs",
    unit: "Bonding",
    summary: "Build molecules, find which are polar, and see what holds them together.",
    teacherSummary: "First version. Students find shapes from electron domains, draw bond dipoles, decide if a molecule is polar, and compare intermolecular forces and boiling points.",
    minutes: 40,
    standards: ["HS-PS1-3"],
    keywords: ["VSEPR", "shape", "polar", "dipole", "electronegativity", "intermolecular forces", "IMF", "hydrogen bonding"],
    picture: { from: "from-violet-500", to: "to-pink-400", emoji: "🧲" },
  }),
  lab("mole-conversions", {
    name: "Moles, particles and mass",
    unit: "Moles",
    summary: "Weigh out samples and convert between moles, particles and mass.",
    teacherSummary: "First version. Students work out molar masses, weigh out amounts in moles, and convert between moles, particles and mass.",
    minutes: 35,
    standards: ["HS-PS1-7"],
    keywords: ["mole", "molar mass", "Avogadro", "particles", "conversion", "dimensional analysis"],
    picture: { from: "from-teal-500", to: "to-emerald-400", emoji: "🥄" },
  }),
  lab("balancing-equations", {
    name: "Balancing equations",
    unit: "Chemical reactions",
    summary: "Build a reaction from atom models, find the atoms left over, and balance it.",
    teacherSummary: "First version. Students change coefficients until every atom has a place, then balance equations on paper, including ones with polyatomic ions.",
    minutes: 35,
    standards: ["HS-PS1-7"],
    keywords: ["balance", "coefficient", "subscript", "conservation of mass", "equation"],
    picture: { from: "from-orange-500", to: "to-yellow-400", emoji: "🔁" },
  }),
  lab("ionic-equations", {
    name: "Ionic equations",
    unit: "Chemical reactions",
    summary: "Mix solutions, find the solid that forms, and write its net ionic equation.",
    teacherSummary: "First version. Students dissolve salts, predict precipitates from the solubility chart, and write molecular, complete ionic and net ionic equations.",
    minutes: 25,
    standards: ["HS-PS1-2", "AP Chemistry 4.2"],
    keywords: ["precipitate", "solubility", "spectator ions", "net ionic", "double replacement"],
    picture: { from: "from-cyan-600", to: "to-blue-400", emoji: "💧" },
  }),
  lab("activity-series", {
    name: "Metals and the activity series",
    unit: "Chemical reactions",
    summary: "Put metals in solutions, rank them, and predict which reactions happen.",
    teacherSummary: "First version. Students rank metals from their own tests, use the activity series to predict single replacement, and balance the equations.",
    minutes: 30,
    standards: ["HS-PS1-2"],
    keywords: ["single replacement", "activity series", "metals", "halogens", "acid", "balancing"],
    picture: { from: "from-slate-500", to: "to-orange-400", emoji: "🔩" },
  }),
  lab("stoichiometry", {
    name: "Stoichiometry: making salt",
    unit: "Stoichiometry",
    summary: "Predict how much salt a reaction makes, make it, dry it, and find the percent yield.",
    teacherSummary: "First version. Students use mole tables to predict a yield, find the limiting reactant, dry their salt to a constant mass and work out the percent yield.",
    minutes: 45,
    standards: ["HS-PS1-7", "AP Chemistry 4.5"],
    keywords: ["stoichiometry", "limiting reactant", "excess", "theoretical yield", "percent yield", "mole ratio"],
    picture: { from: "from-blue-600", to: "to-indigo-400", emoji: "🧂" },
  }),
  lab("gas-laws", {
    name: "Gas laws",
    unit: "Gases",
    summary: "Heat, squeeze and cool a trapped gas, find the gas laws, and use PV = nRT.",
    teacherSummary: "First version. Students explain pressure with particles, find the laws of Gay-Lussac, Charles and Boyle, change Celsius to kelvins and solve PV = nRT.",
    minutes: 25,
    standards: ["HS-PS3-2", "AP Chemistry 3.4"],
    keywords: ["pressure", "volume", "temperature", "kelvin", "ideal gas", "Boyle", "Charles", "Gay-Lussac"],
    picture: { from: "from-sky-600", to: "to-violet-400", emoji: "💨" },
  }),
  lab("redox", {
    name: "Redox: following the electrons",
    unit: "Redox",
    summary: "Watch electrons move from one element to another, and use them to balance an equation.",
    teacherSummary: "First version. Students say what's oxidized and reduced, find oxidation states, name the agents, write half-reactions and balance with electrons.",
    minutes: 40,
    standards: ["HS-PS1-2", "AP Chemistry 4.9"],
    keywords: ["redox", "oxidation", "reduction", "oxidation state", "half-reaction", "oxidizing agent", "electrons", "LEO GER"],
    picture: { from: "from-amber-500", to: "to-teal-500", emoji: "⚡" },
  }),
];
