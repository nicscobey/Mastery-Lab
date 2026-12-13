// Mixing solutions (docs/labs/lab-framework.md §10): concentrations after
// mixing, and a color that blends across a range (an indicator across its
// pH range, a solution across its concentration). Labs keep their own
// chemistry (titration's pH from the charge balance); this is the shared
// arithmetic.

export type RGBA = { r: number; g: number; b: number; a: number };

/** A solute's concentration (mol/L) once `volumeML` of a `concentrationM` solution is in `totalML` of mixture. */
export function diluted(concentrationM: number, volumeML: number, totalML: number): number {
  if (!(totalML > 0)) throw new RangeError("The total volume must be more than zero.");
  return (concentrationM * volumeML) / totalML;
}

export type Portion = { volumeML: number; concentrationM: number };

/** Mixing portions of the same solute: the total volume and the mixture's concentration. */
export function mixed(portions: Portion[]): { volumeML: number; concentrationM: number } {
  const volumeML = portions.reduce((s, p) => s + p.volumeML, 0);
  if (!(volumeML > 0)) return { volumeML: 0, concentrationM: 0 };
  const moles = portions.reduce((s, p) => s + p.concentrationM * p.volumeML, 0);
  return { volumeML, concentrationM: moles / volumeML };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * The color at `x` on a gradient whose `stops` are spread evenly from `low`
 * to `high` (at least 2), holding the end colors outside that range.
 * Channels round to whole numbers, alpha to 0.001.
 */
export function gradientColor(stops: readonly RGBA[], low: number, high: number, x: number): RGBA {
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
  const position = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(position));
  const local = position - i;
  const from = stops[i];
  const to = stops[i + 1];
  return {
    r: Math.round(lerp(from.r, to.r, local)),
    g: Math.round(lerp(from.g, to.g, local)),
    b: Math.round(lerp(from.b, to.b, local)),
    a: Math.round(lerp(from.a, to.a, local) * 1000) / 1000,
  };
}

/** CSS / SVG fill string for a color. */
export function toCss(color: RGBA): string {
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${color.a})`;
}
