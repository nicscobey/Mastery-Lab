import { readFileSync } from "node:fs";
import path from "node:path";

/** What e2e/seed.mjs created this run. */
export type Seed = {
  tag: string;
  password: string;
  teacher: { email: string };
  student: { email: string };
  /** Lena (Period 3): signs in for the live view (8b). */
  lena: { email: string };
  newTeacher: { email: string };
  /** A teacher with exactly one class. */
  oneTeacher: { email: string };
  /** Some of the Canvas import specs (a teacher can start 30 imports a day). */
  importTeacher: { email: string };
  bio: { id: string; name: string };
  /** The signed-in student (in Period 2, has answered Moles practice). */
  studentId: string;
  /** Phase 4 roster: Avery (P2, 1.5× extra time), Lena (P3, needs attention), Riley (P3, to move), Casey (removed from P2). */
  students: Record<"avery" | "lena" | "riley" | "casey", { id: string; name: string }>;
  chem: {
    id: string;
    name: string;
    periods: { id: string; label: string }[];
    units: { atoms: string; moles: string; gases: string };
    skills: { atomic: string; moleConv: string; molarMass: string; gasLaws: string; sigFigs: string };
    practice: { molesPractice: string; atomsReview: string; molesQuiz: string };
    /** Moles practice in Period 2 (an `assignments` row). */
    assignments: { molesP2: string };
    /** Phase 7: a titration lab in Unit 3 (activity), graded in Period 3 (lab assignment); Lena's handed-in attempt, not scored yet. */
    labs: { gasLab: string; gasLabP3: string; lenaAttempt: string };
  };
  phys: { id: string; name: string; skills: { vectors: string }; practice: { vectorsPractice: string } };
  /**
   * Phase 6 (student pages): Avery's second class, from another teacher.
   * Unit 1 done (both skills proficient); Unit 2 current: Function notation
   * improving (Continue), Domain and range almost there, Inverse functions
   * with 2 answers (right, wrong), Graphing functions not started; Unit 3 has nothing assigned. `practice` holds assignment ids.
   */
  alg: {
    id: string;
    name: string;
    period: { id: string; label: string };
    units: { linear: string; functions: string };
    skills: Record<"solving" | "slope" | "notation" | "domain" | "graphing" | "inverse", string>;
    practice: Record<"linearReview" | "notationPractice" | "domainPractice" | "functionsQuiz" | "inversePractice", string>;
  };
  /**
   * Phase 5 (Grades): Period 1 and Period 4. Rocks practice is graded and past
   * due in P1 (due in 3 days in P4); Minerals practice is graded, not due yet;
   * Warm-up is formative. P1: Gia 100%, Mo missing, Lee 0% and late to 100%,
   * Ada adjusted to 85%. P4: Quinn, quiet for 10 days.
   */
  earth: {
    id: string;
    name: string;
    periods: { id: string; label: string }[];
    units: { rocks: string };
    /** rocksQuiz: a draft, ready to publish (phase 7, Assign now). */
    practice: { rocksPractice: string; mineralsPractice: string; warmUp: string; rocksQuiz: string };
    assignments: { rocksE1: string; rocksE4: string; mineralsE1: string };
    students: Record<"gia" | "mo" | "lee" | "ada" | "quinn", { id: string; name: string }>;
  };
  /**
   * Lab MVP: Zoology, a titration lab graded on completion in Period 6, past
   * due. Cy handed in on time (Complete); Lane only after the deadline (Late).
   */
  zoo: {
    id: string;
    name: string;
    period: { id: string; label: string };
    /** The lab's activity id. */
    lab: string;
    students: Record<"cy" | "lane", { id: string; name: string }>;
  };
};

// e2e/run.mjs gives each lane of tests its own seed and sign-ins (E2E_SEED_FILE, E2E_AUTH_DIR).
export const seed: Seed = JSON.parse(readFileSync(process.env.E2E_SEED_FILE ?? path.join(__dirname, ".seed.json"), "utf8"));

export type Account = "teacher" | "student" | "lena" | "newTeacher" | "oneTeacher" | "importTeacher";

export const authFile = (who: Account) => path.join(process.env.E2E_AUTH_DIR ?? path.join(__dirname, ".auth"), `${who}.json`);

export const screenshotDir = path.join(__dirname, "screenshots");
