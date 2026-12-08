import { readFileSync } from "node:fs";
import path from "node:path";

/** What e2e/seed.mjs created this run. */
export type Seed = {
  tag: string;
  password: string;
  teacher: { email: string };
  student: { email: string };
  newTeacher: { email: string };
  /** A teacher with exactly one class. */
  oneTeacher: { email: string };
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
  };
  phys: { id: string; name: string; skills: { vectors: string }; practice: { vectorsPractice: string } };
};

export const seed: Seed = JSON.parse(readFileSync(path.join(__dirname, ".seed.json"), "utf8"));

export type Account = "teacher" | "student" | "newTeacher" | "oneTeacher";

export const authFile = (who: Account) => path.join(__dirname, ".auth", `${who}.json`);

export const screenshotDir = path.join(__dirname, "screenshots");
