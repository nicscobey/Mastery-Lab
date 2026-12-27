// What the library says about each lab and lesson beyond the catalog
// (docs/library-design.md): its topics, the words teachers look for it with,
// and when it's worth using. Labs also need their goals here; a lesson's are
// in lib/lessons/catalog.ts. A new lab or lesson gets one entry
// (lib/test/library.test.ts fails until it does).

export type LibraryNote = {
  /** The part of the subject it's listed under on the library's first page. Never a unit: units belong to each teacher. */
  group: string;
  /** Plain names, the main one first. */
  topics: string[];
  /** Words in a teacher's own unit names that mean this. */
  unitWords?: string[];
  /** More words to find it by, besides its name, topics and the catalog's keywords. */
  words?: string[];
  /** Labs: "Students can ...". */
  goals?: string[];
  mistakes?: string[];
  use: string;
  skip?: string;
};

/** A subject's groups, in the order the library lists them. */
export const GROUPS: Record<string, string[]> = {
  chemistry: ["Measuring", "Atoms", "Bonding", "Moles", "Reactions", "Stoichiometry", "Solutions, acids and bases", "Gases"],
};

export const NOTES: Record<string, LibraryNote> = {
  density: {
    group: "Measuring",
    topics: ["Density", "Measuring"],
    unitWords: ["measurement", "matter", "lab skills"],
    words: ["meniscus", "displacement", "weigh"],
    goals: ["Read a balance and a graduated cylinder", "Find a volume by water displacement", "Calculate a density, and use it to name a metal"],
    use: "When you teach measuring, density or significant figures.",
    skip: "You do a density lab with real metals.",
  },
  "atomic-structure": {
    group: "Atoms",
    topics: ["Atoms, ions and isotopes"],
    unitWords: ["atomic", "periodic table"],
    words: ["cation", "anion", "notation", "shell", "nucleus"],
    goals: ["Say what protons, neutrons and electrons each decide", "Count valence electrons", "Work out the charge of an ion", "Say what isotopes are, and work out an atomic mass"],
    use: "When you teach what atoms are made of, ions or isotopes.",
  },
  "molecular-polarity": {
    group: "Bonding",
    topics: ["Molecular shape", "Polarity", "Intermolecular forces"],
    unitWords: ["bonding", "bonds", "covalent", "compounds", "molecules"],
    words: ["geometry", "IMFs", "boiling point", "lone pair", "electron domain", "Lewis structure"],
    goals: ["Find a shape from its electron domains", "Decide if a molecule is polar from its bonds and shape", "Compare boiling points using intermolecular forces"],
    use: "For students who can’t picture the shapes. It goes well after a model kit.",
    skip: "Your students don’t know Lewis structures yet.",
  },
  "mole-conversions": {
    group: "Moles",
    topics: ["The mole and molar mass", "Mole conversions"],
    unitWords: ["mole", "composition", "quantities"],
    words: ["weigh", "mol", "grams"],
    goals: ["Find a molar mass", "Weigh out a number of moles", "Convert between moles, particles and mass"],
    use: "For students who can do the math but can’t say what a mole is.",
  },
  "balancing-equations": {
    group: "Reactions",
    topics: ["Balancing equations"],
    unitWords: ["reactions", "equations"],
    words: ["atom models", "conservation of matter"],
    goals: ["See why both sides need the same atoms", "Fix leftover atoms with coefficients", "Balance equations that have polyatomic ions"],
    mistakes: ["Changing a subscript to make the atoms match"],
    use: "For students who still change subscripts, or who need to see the atoms.",
    skip: "The Balancing equations lesson went well. Both teach the same thing.",
  },
  "lesson-balancing-equations": {
    group: "Reactions",
    topics: ["Balancing equations"],
    unitWords: ["reactions", "equations"],
    use: "The first time you teach balancing. It covers the harder equations too.",
  },
  "ionic-equations": {
    group: "Reactions",
    topics: ["Ionic equations", "Precipitates"],
    unitWords: ["reactions", "equations", "solutions", "aqueous"],
    words: ["ppt", "dissociation", "dissolve"],
    goals: ["Predict a precipitate from the solubility chart", "Tell spectator ions from the ions that react", "Write a net ionic equation"],
    use: "For students who can’t picture what a spectator ion does.",
  },
  "activity-series": {
    group: "Reactions",
    topics: ["Single replacement", "The activity series"],
    unitWords: ["reactions"],
    words: ["displacement", "copper", "zinc", "types of reactions"],
    goals: ["Rank metals from their own tests", "Use the activity series to predict a reaction, or none", "Balance a single replacement"],
    use: "When you teach single replacement.",
    skip: "You do an activity series lab with real metals.",
  },
  redox: {
    group: "Reactions",
    topics: ["Oxidation and reduction"],
    unitWords: ["electrochemistry", "reactions"],
    words: ["oxidation number", "OIL RIG", "reducing agent"],
    goals: ["Say what’s oxidized and what’s reduced", "Find oxidation states", "Write half-reactions, and balance with electrons"],
    use: "For students who can’t picture electrons moving, or to go on to half-reactions.",
  },
  "lesson-mole-ratios": {
    group: "Stoichiometry",
    topics: ["Mole ratios"],
    words: ["recipe", "flip", "ICE table", "upside down"],
    use: "The first day of stoichiometry. Everything after it builds on this.",
    skip: "Students can already go from moles to moles in a BCA table.",
  },
  stoichiometry: {
    group: "Stoichiometry",
    topics: ["Limiting reactants", "Percent yield"],
    words: ["leftover", "actual yield", "BCA table", "limiting reagent", "grams"],
    goals: ["Predict a product’s mass before reacting", "Find the limiting reactant", "Work out percent yield"],
    use: "Near the end of stoichiometry, because it uses all of it together.",
    skip: "You do a percent yield lab with real equipment.",
  },
  titration: {
    group: "Solutions, acids and bases",
    topics: ["Titration", "Acids and bases", "Molarity"],
    unitWords: ["solutions", "neutralization"],
    words: ["titrate", "endpoint", "pipette"],
    goals: ["Set up and read a burette", "Find an endpoint with an indicator", "Calculate an unknown concentration"],
    use: "Before the real titration, so class time goes to technique.",
  },
  "gas-laws": {
    group: "Gases",
    topics: ["Gas laws", "Kinetic theory"],
    words: ["PV = nRT", "gases", "KMT", "balloon", "particles"],
    goals: ["Explain pressure with particles hitting the walls", "Predict what happens when pressure, volume or temperature is held still", "Solve problems with PV = nRT"],
    mistakes: ["Using degrees Celsius in PV = nRT"],
    use: "When you teach gases. It shows the particles students can’t see.",
  },
};
