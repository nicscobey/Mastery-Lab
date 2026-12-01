// Indicator colors: given a pH, a display color that blends smoothly across
// the indicator's transition range (linear in pH between color stops), and
// holds the end colors outside it.

export type RGBA = { r: number; g: number; b: number; a: number };

export type IndicatorId = "phenolphthalein" | "bromothymol_blue" | "methyl_orange";

export type Indicator = {
  id: IndicatorId;
  name: string;
  /** Transition range, pH. */
  lowPH: number;
  highPH: number;
  /** Colors from lowPH to highPH, evenly spaced across the range (at least 2). */
  stops: RGBA[];
  /** Available in guided mode (otherwise free play only). */
  guided: boolean;
};

const CLEAR: RGBA = { r: 255, g: 255, b: 255, a: 0 };

export const INDICATORS: Record<IndicatorId, Indicator> = {
  phenolphthalein: {
    id: "phenolphthalein",
    name: "Phenolphthalein",
    lowPH: 8.2,
    highPH: 10.0,
    // Colorless to pink.
    stops: [CLEAR, { r: 236, g: 64, b: 160, a: 0.85 }],
    guided: true,
  },
  bromothymol_blue: {
    id: "bromothymol_blue",
    name: "Bromothymol blue",
    lowPH: 6.0,
    highPH: 7.6,
    // Yellow, through green, to blue.
    stops: [
      { r: 232, g: 204, b: 44, a: 0.85 },
      { r: 76, g: 160, b: 80, a: 0.85 },
      { r: 30, g: 90, b: 200, a: 0.85 },
    ],
    guided: false,
  },
  methyl_orange: {
    id: "methyl_orange",
    name: "Methyl orange",
    lowPH: 3.1,
    highPH: 4.4,
    // Red, through orange, to yellow.
    stops: [
      { r: 214, g: 40, b: 40, a: 0.85 },
      { r: 240, g: 128, b: 40, a: 0.85 },
      { r: 245, g: 204, b: 50, a: 0.85 },
    ],
    guided: false,
  },
};

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** The indicator's color at a pH (clamped to its end colors outside the range). */
export function indicatorColor(id: IndicatorId, pH: number): RGBA {
  const indicator = INDICATORS[id];
  const { stops } = indicator;
  const t = Math.min(1, Math.max(0, (pH - indicator.lowPH) / (indicator.highPH - indicator.lowPH)));
  const position = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(position));
  const local = position - i;
  const from = stops[i];
  const to = stops[i + 1];
  return {
    r: Math.round(mix(from.r, to.r, local)),
    g: Math.round(mix(from.g, to.g, local)),
    b: Math.round(mix(from.b, to.b, local)),
    a: Math.round(mix(from.a, to.a, local) * 1000) / 1000,
  };
}

/** CSS / SVG fill string for a color. */
export function toCss(color: RGBA): string {
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${color.a})`;
}
