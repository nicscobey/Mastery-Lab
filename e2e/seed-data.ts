import { readFileSync } from "node:fs";
import path from "node:path";

/** What e2e/seed.mjs created this run. */
export type Seed = {
  tag: string;
  password: string;
  teacher: { email: string };
  student: { email: string };
  newTeacher: { email: string };
  chem: {
    id: string;
    name: string;
    periods: { id: string; label: string }[];
    units: { atoms: string; moles: string; gases: string };
    skills: { atomic: string; moleConv: string; molarMass: string; gasLaws: string; sigFigs: string };
    practice: { molesPractice: string; atomsReview: string; molesQuiz: string };
  };
  phys: { id: string; name: string; skills: { vectors: string }; practice: { vectorsPractice: string } };
};

export const seed: Seed = JSON.parse(readFileSync(path.join(__dirname, ".seed.json"), "utf8"));

export const authFile = (who: "teacher" | "student" | "newTeacher") => path.join(__dirname, ".auth", `${who}.json`);

export const screenshotDir = path.join(__dirname, "screenshots");
