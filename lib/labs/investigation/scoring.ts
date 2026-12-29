import { SUB, TESTS, g3, gasOf, lostOf, saw, would } from "./chem";
import { ALL_CHECKS } from "./checks";
import { AUTO_POINTS, BUDGET, MAX_POINTS, POINTS, SCORING_VERSION, type Jar, type SubId, type TestId } from "./constants";
import type { State } from "./model";

// The score (docs/labs/investigation-lab.md §5), out of 10: predicting 5,
// ruling out with evidence 2, naming it 1, less a point for each test after
// the fourth, and 2 for the proof, which the teacher reads. Everything else
// is worked out from the log. There's no grade until the proof is read.

export type PartId = "predict" | "rule" | "name" | "extra" | "proof";
export type Part = { id: PartId; points: number; max: number; right?: number; tried?: number };
export type Reading = { points: number; note: string; readAt: string; version: number };
/** `points` is out of 10 (or out of 8 while the proof is waiting); `total` is the stored percent. */
export type Score = { version: string; points: number; outOf: number; total: number | null; areas: Part[]; reading: Reading | null };

/** Half points: a teacher's choices for the proof. */
export const PROOF_CHOICES = [0, 0.5, 1, 1.5, 2] as const;
/** The longest note to a student (public.lab_readings). */
export const NOTE_MAX = 1000;
export const isProofPoints = (x: unknown): x is number => (PROOF_CHOICES as readonly unknown[]).includes(x);

const values = (o: Partial<Record<string, boolean>>) => Object.values(o).filter((v): v is boolean => v !== undefined);
/** Part marks go down to the half point below; nothing tried earns nothing. */
function part(id: PartId, tries: boolean[], max: number): Part {
  const right = tries.filter(Boolean).length;
  return { id, max, right, tried: tries.length, points: tries.length ? Math.floor((right / tries.length) * max * 2 + 1e-9) / 2 : 0 };
}

export const extraTests = (s: State) => Math.max(0, s.ran.length - BUDGET);

/** The parts worked out from the log. */
export function autoParts(s: State): Part[] {
  const extra = extraTests(s);
  return [
    part("predict", values(s.firstGuess), POINTS.predict),
    part("rule", values(s.firstRule), POINTS.rule),
    { id: "name", max: POINTS.name, points: s.proven && !s.misnamed ? POINTS.name : 0 },
    ...(extra ? [{ id: "extra" as const, max: 0, points: -extra }] : []),
  ];
}

export function scoreOf(s: State, reading: Reading | null): Score {
  const areas = autoParts(s);
  const auto = Math.max(0, areas.reduce((n, p) => n + p.points, 0));
  if (!reading) return { version: SCORING_VERSION, points: auto, outOf: AUTO_POINTS, total: null, areas, reading: null };
  const points = auto + reading.points;
  return { version: SCORING_VERSION, points, outOf: MAX_POINTS, total: points * (100 / MAX_POINTS), areas: [...areas, { id: "proof", points: reading.points, max: POINTS.proof }], reading };
}

/** "7" or "7.5". */
export const pointsText = (n: number) => String(Math.round(n * 2) / 2);

// ---------------------------------------------------------------- what the report says

/** One good way to put the proof. */
export function modelProof({ run, by }: { run: SubId; by: TestId }, j: Jar): string {
  const { formula, molarMass } = SUB[run];
  if (by === "weigh") {
    const other = molarMass ? `have given off about ${g3(gasOf(run, j.powderG))} g of CO₂` : "have given off no CO₂";
    const own = SUB[j.jar].molarMass ? `, close to the ${g3(gasOf(j.jar, j.powderG))} g I calculated for ${SUB[j.jar].formula}` : "";
    return `If the jar held ${formula}, ${j.powderG.toFixed(2)} g of it would ${other}. I measured ${lostOf(j.jar, j.powderG).toFixed(2)} g${own}. So it can’t be ${formula}.`;
  }
  return `If the jar held ${formula}, it would ${would(by, run, j.powderG)}. ${TESTS[by].why[run]} I saw something else. ${saw(by, j)} So it can’t be ${formula}.`;
}

/** Predictions missed the first time, each with what's right. */
export function missedPredictions(s: State, j: Jar): { title: string; why: string }[] {
  return Object.entries(s.firstGuess)
    .filter(([, right]) => right === false)
    .map(([k]) => {
      const [t, x] = k.split(":") as [TestId, SubId];
      const m = SUB[x].molarMass;
      return {
        title: `${SUB[x].formula}, ${TESTS[t].title.toLowerCase()}`,
        why: t === "weigh" && m ? `${j.powderG.toFixed(2)} ÷ ${m} × 44.01 = ${g3(gasOf(x, j.powderG))} g of CO₂.` : TESTS[t].why[x],
      };
    });
}

/** Quick checks that took more than one try, or were shown. */
export const checksToReview = (s: State) => ALL_CHECKS.filter((c) => s.checks[c.id] && (s.checks[c.id].tries > 1 || s.checks[c.id].shown)).map((c) => ({ id: c.id, ask: c.ask, how: c.how }));
