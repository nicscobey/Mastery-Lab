import { trialVolumeML, type AttemptRecord } from "./attempt";
import { equivalenceOf, overshootML, trialName } from "./scoring";

// The free play report (docs/lab-attempts-design.md §6): the readings and
// results, with no points. What the rubric would look at, shown as it is:
// each trial's readings and titre, how far past the endpoint it went, how
// closely the titres agree, the concordant mean, and the true unknown.

/** Titres agree ("concordant") when they're within this of each other, mL. */
export const CONCORDANT_ML = 0.1;

export type ReportTrial = {
  trial: number;
  name: string;
  rough: boolean;
  initialML: number | null;
  finalML: number | null;
  titreML: number | null;
  /** Past the endpoint, mL (negative: stopped short); null until finished. */
  overshootML: number | null;
};

export type FreePlayReport = {
  trials: ReportTrial[];
  /** Highest minus lowest finished titre (rough trial left out), mL; null with fewer than two. */
  spreadML: number | null;
  /** The largest set of titres within 0.10 mL of each other (at least two), else empty. */
  concordant: number[];
  /** Their mean, to 0.01 mL; null with no concordant titres. */
  meanML: number | null;
  /** NaOH the unknown needed, mL. */
  equivalenceML: number;
  unknownM: number;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The largest set of values within `within` of each other (ties: the earlier, lower set). */
export function concordantSet(values: number[], within = CONCORDANT_ML): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  let best: number[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] - sorted[i] <= within + 1e-9) j += 1;
    if (j - i + 1 > best.length) best = sorted.slice(i, j + 1);
  }
  return best.length >= 2 ? best : [];
}

export function freePlayReport(record: AttemptRecord): FreePlayReport {
  const trials: ReportTrial[] = record.trials.map((t) => {
    const titre = trialVolumeML(t);
    return {
      trial: t.trial,
      name: trialName(t.trial),
      rough: t.rough,
      initialML: t.initialReadingML,
      finalML: t.finalReadingML,
      titreML: titre,
      overshootML: titre === null ? null : overshootML(record, t.trial),
    };
  });
  const titres = trials.filter((t) => !t.rough && t.titreML !== null).map((t) => t.titreML as number);
  const concordant = concordantSet(titres);
  return {
    trials,
    spreadML: titres.length >= 2 ? r2(Math.max(...titres) - Math.min(...titres)) : null,
    concordant,
    meanML: concordant.length ? r2(concordant.reduce((a, b) => a + b, 0) / concordant.length) : null,
    equivalenceML: r2(equivalenceOf(record)),
    unknownM: record.header.unknown.concentrationM,
  };
}
