// The unlabeled jar (docs/labs/investigation-lab.md): the first
// Investigation lab. A white powder is one of six substances; the student
// chooses tests, does them on the bench, and proves which one it is.

export const LAB_ID = "unlabeled-jar";
export const LAB_VERSION = "1.0.0";
export const SCORING_VERSION = "1.0.0";

/** Tests that cost nothing; each one after these costs a point. */
export const BUDGET = 4;
/** What each part is worth, in points out of 10. Explaining the proof is read by the teacher. */
export const POINTS = { predict: 5, rule: 2, name: 1, proof: 2 } as const;
export const MAX_POINTS = POINTS.predict + POINTS.rule + POINTS.name + POINTS.proof;
/** The part worked out here, before the teacher reads the proof. */
export const AUTO_POINTS = MAX_POINTS - POINTS.proof;
/** The longest proof that's kept (the database's limit on answers is 4 KB; three bytes a letter is the most it takes here). */
export const PROOF_MAX = 1200;

export const SUBSTANCES = ["NaCl", "Na2CO3", "NaHCO3", "CaCO3", "MgSO4", "sugar"] as const;
export type SubId = (typeof SUBSTANCES)[number];
export const TEST_IDS = ["water", "conduct", "acid", "mix", "flame", "weigh"] as const;
export type TestId = (typeof TEST_IDS)[number];

/** What's in the jar, the powder that gets weighed, and what the acid and its beaker weigh. */
export type Jar = { jar: SubId; powderG: number; baseG: number };
export const POWDER_G = [2, 2.4, 2.5, 3] as const;
export const BASE_G = [148.37, 151.62, 146.85, 153.14] as const;
/** A first jar is always one of these, so the CO₂ calculation is needed. */
export const FIRST_JARS: readonly SubId[] = ["Na2CO3", "NaHCO3"];

export const isSub = (x: unknown): x is SubId => SUBSTANCES.includes(x as SubId);
export const isTest = (x: unknown): x is TestId => TEST_IDS.includes(x as TestId);
