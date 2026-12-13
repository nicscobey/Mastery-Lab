import { diluted } from "@/lib/labs/core/sim/mix";
import { ANALYTE_VOLUME_ML, KW, TITRANT_CONCENTRATION_M } from "./constants";

// pH of the flask from the exact charge balance, including water's
// autoionization, so the curve is smooth through the endpoint:
//
//   [H+] + [Na+] = [OH-] + [A-],   [OH-] = Kw / [H+]
//
// [Na+] is the NaOH added divided by the total volume. [A-] depends on the
// acid: for a strong acid it's the total acid concentration. A weak acid
// (e.g. acetic acid, Ka 1.8e-5) can be added later as another Acid kind with
// [A-] = C·Ka / (Ka + [H+]); the solver below already handles any [A-] that
// doesn't increase with [H+].

/** The acid in the flask. Only strong acids exist in v1. */
export type Acid = { kind: "strong"; name: string };

export const HCL: Acid = { kind: "strong", name: "HCl" };

/**
 * Conjugate-base concentration [A-] for total acid concentration `c`.
 * A weak acid will also need [H+] here: [A-] = c·Ka / (Ka + [H+]).
 */
function conjugateBase(acid: Acid, c: number): number {
  switch (acid.kind) {
    case "strong":
      return c;
  }
}

export type FlaskInput = {
  /** Acid concentration in the flask before any base, mol/L. */
  acidConcentrationM: number;
  /** NaOH added so far, mL (≥ 0). */
  baseVolumeML: number;
  /** Defaults: 25.00 mL of HCl, 0.100 M NaOH. */
  acidVolumeML?: number;
  baseConcentrationM?: number;
  acid?: Acid;
};

/** [H+] in the flask, mol/L. */
export function hydrogenIonConcentration(input: FlaskInput): number {
  const acidVolume = input.acidVolumeML ?? ANALYTE_VOLUME_ML;
  const baseConcentration = input.baseConcentrationM ?? TITRANT_CONCENTRATION_M;
  const acid = input.acid ?? HCL;
  if (!(input.baseVolumeML >= 0) || !(acidVolume > 0) || !(input.acidConcentrationM >= 0)) {
    throw new RangeError("Volumes and concentrations must be non-negative numbers.");
  }

  // Exact amounts (mmol) over the total volume (mL) give mol/L.
  const totalML = acidVolume + input.baseVolumeML;
  const acidTotal = diluted(input.acidConcentrationM, acidVolume, totalML);
  const sodium = diluted(baseConcentration, input.baseVolumeML, totalML);

  // Charge balance residual; increasing in [H+], so bisect on log10([H+]).
  const residual = (h: number) => h + sodium - KW / h - conjugateBase(acid, acidTotal);
  let lo = -16; // log10 [H+]
  let hi = 1;
  for (let i = 0; i < 200; i += 1) {
    const mid = (lo + hi) / 2;
    if (residual(10 ** mid) > 0) hi = mid;
    else lo = mid;
  }
  return 10 ** ((lo + hi) / 2);
}

/** pH of the flask. */
export function flaskPH(input: FlaskInput): number {
  return -Math.log10(hydrogenIonConcentration(input));
}
