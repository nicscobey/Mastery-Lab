// Fixed values for the titration lab (docs/titration-lab.md).

export const LAB_ID = "titration";
/** Bump when the chemistry or the attempt record format changes. */
export const LAB_VERSION = "1.0.0";

/** HCl pipetted into the flask, mL. */
export const ANALYTE_VOLUME_ML = 25.0;
/** NaOH titrant concentration, mol/L. */
export const TITRANT_CONCENTRATION_M = 0.1;

/** Unknown HCl range, mol/L (inclusive), rounded to 3 decimal places. */
export const UNKNOWN_MIN_M = 0.08;
export const UNKNOWN_MAX_M = 0.12;

/** Burette capacity and the volume of one drop, mL. Readings round to one drop. */
export const BURETTE_CAPACITY_ML = 50.0;
export const DROP_ML = 0.05;

/** Ion product of water at 25 °C. */
export const KW = 1.0e-14;
