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
  biology: ["Bones", "Muscles"],
};

/** One region on the dissection table (lib/labs/dissection/labs.ts). */
const muscles = (what: string, words: string[], goal: string): LibraryNote => ({
  group: "Muscles",
  topics: [`Muscles of the ${what}`, "Origins and insertions"],
  unitWords: ["muscular", "muscles", "musculoskeletal", "anatomy"],
  words: ["dissection", "cadaver", "virtual dissection", "peel", "layers", "tendon", "contraction", "movement", "anatomy and physiology", "A&P", "lab practical", ...words],
  goals: [`Name the muscles of the ${what}, and say how they lie over each other`, "Say what each muscle does", "Find each muscle’s origin and insertion", goal],
  mistakes: ["Thinking a muscle can push", "Mixing up origin and insertion"],
  use: "When you teach the muscular system. It works as practice before or after a real dissection.",
  skip: "Your course doesn’t ask for origins and insertions.",
});

export const NOTES: Record<string, LibraryNote> = {
  "dissection-arm-bones": {
    group: "Bones",
    topics: ["Bones of the shoulder, arm and hand", "Bone landmarks"],
    unitWords: ["skeletal", "skeleton", "bones", "musculoskeletal", "anatomy", "joints"],
    words: ["dissection table", "skeletal system", "bone markings", "bony landmarks", "collarbone", "shoulder blade", "funny bone", "wrist bones", "finger bones", "olecranon", "trochlea", "capitulum", "acromion", "glenoid", "coracoid", "tubercle", "tuberosity", "epicondyle", "process", "appendicular skeleton", "anatomy and physiology", "A&P", "lab practical"],
    goals: ["Name the bones of the shoulder, arm and hand", "Find the key parts of each bone, and say what’s there", "Say how the shape of a bone fits what its joint does"],
    mistakes: ["Mixing up the radius and the ulna", "Thinking bumps on a bone are random"],
    use: "When you teach the skeletal system. It goes well before the muscles of the arm.",
    skip: "You have real bones or good casts for every group.",
  },
  "dissection-trunk-bones": {
    group: "Bones",
    topics: ["The spine and rib cage", "Bone landmarks"],
    unitWords: ["skeletal", "skeleton", "bones", "musculoskeletal", "anatomy", "joints"],
    words: ["dissection table", "skeletal system", "bone markings", "bony landmarks", "vertebral column", "spinal column", "backbone", "vertebrae", "vertebra", "cervical", "thoracic", "lumbar", "atlas and axis", "dens", "sacrum", "tailbone", "coccyx", "breastbone", "sternum", "manubrium", "xiphoid process", "true ribs", "false ribs", "floating ribs", "rib cage", "thoracic cage", "intervertebral disc", "slipped disc", "spinous process", "axial skeleton", "anatomy and physiology", "A&P", "lab practical"],
    goals: ["Name the parts of the spine and the rib cage", "Find the key parts of a vertebra, and say what each is for", "Say how the spine changes from the neck to the lower back, and why"],
    mistakes: ["Thinking men and women have different numbers of ribs", "Thinking the spine is one bone, or that every vertebra is the same"],
    use: "When you teach the skeletal system. It goes well before the lungs and the spinal cord.",
    skip: "You have a jointed skeleton for every group.",
  },
  "dissection-skull-bones": {
    group: "Bones",
    topics: ["Bones of the skull", "Bone landmarks"],
    unitWords: ["skeletal", "skeleton", "bones", "musculoskeletal", "anatomy", "joints"],
    words: ["dissection table", "skeletal system", "bone markings", "bony landmarks", "cranium", "cranial bones", "facial bones", "sutures", "coronal suture", "sagittal suture", "squamous suture", "lambdoid suture", "foramen magnum", "occipital condyles", "mastoid process", "zygomatic arch", "ear canal", "eye socket", "orbit", "sinuses", "sinus", "forehead", "cheekbone", "jaw", "jawbone", "upper jaw", "lower jaw", "axial skeleton", "anatomy and physiology", "A&P", "lab practical"],
    goals: ["Name the bones of the skull and face", "Find the main sutures, and say which bones they join", "Say what passes through, attaches to or rests on the key parts"],
    mistakes: ["Thinking the skull is one bone", "Thinking the nose is made of bone all the way down"],
    use: "When you teach the skeletal system. It goes well before the brain and the senses.",
    skip: "You have a skull that comes apart for every group.",
  },
  "dissection-leg-bones": {
    group: "Bones",
    topics: ["Bones of the hip, leg and foot", "Bone landmarks"],
    unitWords: ["skeletal", "skeleton", "bones", "musculoskeletal", "anatomy", "joints"],
    words: ["dissection table", "skeletal system", "bone markings", "bony landmarks", "thigh bone", "kneecap", "shin bone", "heel bone", "ankle bones", "toe bones", "hip bone", "pelvis", "pelvic girdle", "ilium", "ischium", "pubis", "iliac crest", "acetabulum", "obturator foramen", "trochanter", "condyle", "malleolus", "talus", "calcaneus", "process", "appendicular skeleton", "anatomy and physiology", "A&P", "lab practical"],
    goals: ["Name the bones of the hip, leg and foot", "Find the key parts of each bone, and say what’s there", "Say how the hip, leg and foot are built to carry weight"],
    mistakes: ["Mixing up the tibia and the fibula", "Thinking the hip is one simple bone"],
    use: "When you teach the skeletal system. It goes well before the muscles of the leg.",
    skip: "You have real bones or good casts for every group.",
  },
  "dissection-abs": muscles("abs", ["external oblique", "internal oblique", "rectus abdominis", "transversus abdominis", "core", "six pack", "stomach", "obliques", "trunk"], "Tell the layers apart by which way their fibers run"),
  "dissection-arm": muscles("upper arm", ["deltoid", "biceps brachii", "coracobrachialis", "brachialis", "triceps brachii", "elbow", "shoulder", "flexor", "extensor", "antagonist", "opposing muscles"], "Say which muscles bend the elbow and which straighten it"),
  "dissection-forearm": muscles("forearm", ["brachioradialis", "flexor carpi ulnaris", "flexor carpi radialis", "pronator teres", "flexor digitorum superficialis", "extensor carpi radialis", "extensor digitorum", "extensor carpi ulnaris", "wrist", "fingers", "hand", "grip", "flexor", "extensor"], "Tell the muscles that bend the wrist from the ones that bend it back"),
  "dissection-thigh": muscles("thigh", ["sartorius", "rectus femoris", "vastus lateralis", "vastus medialis", "adductor longus", "gracilis", "biceps femoris", "semitendinosus", "semimembranosus", "quads", "quadriceps", "hamstrings", "knee", "hip", "leg", "adductors"], "Say which muscles straighten the knee and which bend it"),
  "dissection-leg": muscles("lower leg", ["tibialis anterior", "extensor digitorum longus", "fibularis longus", "peroneus longus", "gastrocnemius", "soleus", "calf", "shin", "ankle", "foot", "Achilles tendon"], "Say which muscles point the foot and which lift it"),
  density: {
    group: "Measuring",
    topics: ["Density", "Measuring"],
    unitWords: ["measurement", "matter", "lab skills"],
    words: ["meniscus", "displacement", "weigh", "mass and volume", "d = m/v", "sig figs", "significant figures", "measurement", "accuracy", "precision", "percent error", "lab equipment", "identify a metal", "physical properties", "float", "sink", "triple beam balance"],
    goals: ["Read a balance and a graduated cylinder", "Find a volume by water displacement", "Calculate a density, and use it to name a metal"],
    use: "When you teach measuring, density or significant figures.",
    skip: "You do a density lab with real metals.",
  },
  "unlabeled-jar": {
    group: "Reactions",
    topics: ["Identifying a substance", "Evidence"],
    unitWords: ["reactions", "properties", "lab skills"],
    words: ["investigation", "unknown", "mystery", "white powder", "claim evidence reasoning", "CER", "flame test", "precipitate", "conductivity", "indicator", "CO2", "carbon dioxide", "carbonate", "bicarbonate", "baking soda", "washing soda", "table salt", "Epsom salt", "chalk", "sugar", "qualitative analysis"],
    goals: ["Predict what a test would show before doing it", "Rule a substance out with evidence, and say which test shows it", "Use the mass of a gas to tell two compounds apart", "Write a proof that something can’t be true"],
    mistakes: ["Thinking one test proves what a substance is", "Thinking mass is lost for good when a gas leaves"],
    use: "Near the end of reactions and stoichiometry, once students can work out a mass of gas.",
    skip: "Your students haven’t worked with molar mass yet.",
  },
  "atomic-structure": {
    group: "Atoms",
    topics: ["Atoms, ions and isotopes"],
    unitWords: ["atomic", "periodic table"],
    words: ["cation", "anion", "notation", "shell", "nucleus", "atom", "atomic number", "mass number", "average atomic mass", "subatomic particles", "periodic table", "elements", "ion charge", "Bohr model", "electron configuration", "energy levels", "abundance"],
    goals: ["Say what protons, neutrons and electrons each decide", "Count valence electrons", "Work out the charge of an ion", "Say what isotopes are, and work out an atomic mass"],
    use: "When you teach what atoms are made of, ions or isotopes.",
  },
  "molecular-polarity": {
    group: "Bonding",
    topics: ["Molecular shape", "Polarity", "Intermolecular forces"],
    unitWords: ["bonding", "bonds", "covalent", "molecules"],
    words: ["molecular geometry", "IMFs", "boiling point", "lone pair", "electron domain", "Lewis dot structure", "covalent bonding", "hydrogen bond", "dipole dipole", "London dispersion", "van der Waals", "electronegativity", "nonpolar", "molecule shapes", "tetrahedral", "bent", "trigonal planar", "trigonal pyramidal", "linear", "bond angles", "3D models"],
    goals: ["Find a shape from its electron domains", "Decide if a molecule is polar from its bonds and shape", "Compare boiling points using intermolecular forces"],
    use: "For students who can’t picture the shapes. It goes well after a model kit.",
    skip: "Your students don’t know Lewis structures yet.",
  },
  "mole-conversions": {
    group: "Moles",
    topics: ["The mole and molar mass", "Mole conversions"],
    unitWords: ["mole", "composition", "quantities"],
    words: ["weigh", "mol", "grams to moles", "moles to grams", "moles to atoms", "Avogadro’s number", "6.02", "6.022", "dimensional analysis", "molecular mass", "formula mass", "molecular weight", "representative particles", "converting units"],
    goals: ["Find a molar mass", "Weigh out a number of moles", "Convert between moles, particles and mass"],
    use: "For students who can do the math but can’t say what a mole is.",
  },
  "balancing-equations": {
    group: "Reactions",
    topics: ["Balancing equations"],
    unitWords: ["reactions", "equations"],
    words: ["atom models", "conservation of matter", "conservation of mass", "chemical equations", "chemical reactions", "coefficients", "subscripts", "reactants and products", "counting atoms"],
    goals: ["See why both sides need the same atoms", "Fix leftover atoms with coefficients", "Balance equations that have polyatomic ions"],
    mistakes: ["Changing a subscript to make the atoms match"],
    use: "For students who still change subscripts, or who need to see the atoms.",
    skip: "The Balancing equations lesson went well. Both teach the same thing.",
  },
  "lesson-balancing-equations": {
    group: "Reactions",
    topics: ["Balancing equations"],
    unitWords: ["reactions", "equations"],
    words: ["conservation of mass", "conservation of matter", "chemical equations", "chemical reactions", "coefficients", "reactants and products", "counting atoms", "polyatomic ions", "combustion"],
    use: "The first time you teach balancing. It covers the harder equations too.",
  },
  "ionic-equations": {
    group: "Reactions",
    topics: ["Ionic equations", "Precipitates"],
    unitWords: ["reactions", "net equations", "solutions", "aqueous"],
    words: ["ppt", "precipitation reactions", "precipitate", "solubility rules", "solubility table", "soluble", "insoluble", "dissociation", "dissolve", "dissolving", "double replacement", "double displacement", "complete ionic equation", "aqueous solutions", "aq", "electrolytes"],
    goals: ["Predict a precipitate from the solubility chart", "Tell spectator ions from the ions that react", "Write a net ionic equation"],
    use: "For students who can’t picture what a spectator ion does.",
  },
  "activity-series": {
    group: "Reactions",
    topics: ["Single replacement", "The activity series"],
    unitWords: ["reactions"],
    words: ["single displacement", "copper", "zinc", "magnesium", "silver", "silver nitrate", "types of reactions", "reactivity series", "reactive metals", "metal reactivity", "predicting products", "corrosion"],
    goals: ["Rank metals from their own tests", "Use the activity series to predict a reaction, or none", "Balance a single replacement"],
    use: "When you teach single replacement.",
    skip: "You do an activity series lab with real metals.",
  },
  redox: {
    group: "Reactions",
    topics: ["Oxidation and reduction"],
    unitWords: ["electrochemistry", "reactions"],
    words: ["oxidation numbers", "OIL RIG", "LEO GER", "reducing agent", "oxidizing agent", "oxidizer", "electron transfer", "electrochemistry", "half reactions", "rust"],
    goals: ["Say what’s oxidized and what’s reduced", "Find oxidation states", "Write half-reactions, and balance with electrons"],
    use: "For students who can’t picture electrons moving, or to go on to half-reactions.",
  },
  "lesson-mole-ratios": {
    group: "Stoichiometry",
    topics: ["Mole ratios"],
    words: ["recipe", "flip", "ICE table", "upside down", "molar ratio", "mole to mole", "moles to moles", "stoichiometry", "stoich", "intro to stoichiometry", "coefficients", "BCA table", "conversion factor"],
    use: "The first day of stoichiometry. Everything after it builds on this.",
    skip: "Students can already go from moles to moles in a BCA table.",
  },
  stoichiometry: {
    group: "Stoichiometry",
    topics: ["Limiting reactants", "Percent yield"],
    words: ["leftover", "actual yield", "theoretical yield", "BCA table", "limiting reagent", "excess reactant", "excess reagent", "grams to grams", "mass to mass", "gram to gram", "stoich"],
    goals: ["Predict a product’s mass before reacting", "Find the limiting reactant", "Work out percent yield"],
    use: "Near the end of stoichiometry, because it uses all of it together.",
    skip: "You do a percent yield lab with real equipment.",
  },
  titration: {
    group: "Solutions, acids and bases",
    topics: ["Titration", "Acids and bases", "Molarity"],
    unitWords: ["solutions", "neutralization"],
    words: ["titrate", "endpoint", "end point", "equivalence point", "pipette", "burette", "buret", "pH", "indicator", "phenolphthalein", "neutralization", "neutralize", "strong acid", "strong base", "vinegar", "M1V1", "concentration", "standard solution"],
    goals: ["Set up and read a burette", "Find an endpoint with an indicator", "Calculate an unknown concentration"],
    use: "Before the real titration, so class time goes to technique.",
  },
  "gas-laws": {
    group: "Gases",
    topics: ["Gas laws", "Kinetic theory"],
    unitWords: ["kinetic molecular theory"],
    words: ["PV = nRT", "gases", "KMT", "kinetic molecular theory", "balloon", "particles", "ideal gas law", "combined gas law", "Boyle’s law", "Charles’s law", "Charles law", "Gay-Lussac’s law", "Avogadro’s law", "pressure", "volume", "temperature", "Kelvin", "ideal gases"],
    goals: ["Explain pressure with particles hitting the walls", "Predict what happens when pressure, volume or temperature is held still", "Solve problems with PV = nRT"],
    mistakes: ["Using degrees Celsius in PV = nRT"],
    use: "When you teach gases. It shows the particles students can’t see.",
  },
};
