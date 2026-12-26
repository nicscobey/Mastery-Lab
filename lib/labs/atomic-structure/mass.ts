// Average atomic mass, as the class notes work it out: each isotope's mass
// times its percent abundance (as a decimal) is its relative mass, and the
// relative masses add up to the element's atomic mass. Pure, no React.

export type Isotope = { massNumber: number; /** In amu. */ mass: number; percent: number };
export type Mixture = { symbol: string; name: string; isotopes: readonly [Isotope, Isotope] };

export const CHLORINE: Mixture = { symbol: "Cl", name: "chlorine", isotopes: [{ massNumber: 35, mass: 34.97, percent: 75.76 }, { massNumber: 37, mass: 36.97, percent: 24.24 }] };
export const BORON: Mixture = { symbol: "B", name: "boron", isotopes: [{ massNumber: 10, mass: 10.01, percent: 19.9 }, { massNumber: 11, mass: 11.01, percent: 80.1 }] };
export const LITHIUM: Mixture = { symbol: "Li", name: "lithium", isotopes: [{ massNumber: 6, mass: 6.015, percent: 7.59 }, { massNumber: 7, mass: 7.016, percent: 92.41 }] };
export const COPPER: Mixture = { symbol: "Cu", name: "copper", isotopes: [{ massNumber: 63, mass: 62.93, percent: 69.15 }, { massNumber: 65, mass: 64.93, percent: 30.85 }] };
export const GALLIUM: Mixture = { symbol: "Ga", name: "gallium", isotopes: [{ massNumber: 69, mass: 68.93, percent: 60.11 }, { massNumber: 71, mass: 70.92, percent: 39.89 }] };
export const SILVER: Mixture = { symbol: "Ag", name: "silver", isotopes: [{ massNumber: 107, mass: 106.91, percent: 51.84 }, { massNumber: 109, mass: 108.9, percent: 48.16 }] };

export const labelOf = (m: Mixture, i: Isotope) => `${m.symbol}-${i.massNumber}`;
/** 75.76% as a decimal, with the digits it was given: "0.7576". */
export const decimalOf = (i: Isotope) => {
  const digits = (String(i.percent).split(".")[1] ?? "").length;
  return (i.percent / 100).toFixed(digits + 2);
};
const share = (i: Isotope) => (i.mass * i.percent) / 100;
/** An isotope's relative mass, to four figures. */
export const relativeMass = (i: Isotope) => share(i).toPrecision(4);
/** The element's atomic mass, to two decimal places, as on most periodic tables. */
export const atomicMass = (m: Mixture) => m.isotopes.reduce((sum, i) => sum + share(i), 0).toFixed(2);
/** The whole sum in words. */
export const sumText = (m: Mixture) => `${m.isotopes.map(relativeMass).join(" + ")} = ${atomicMass(m)}`;
