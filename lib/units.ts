// The units STEMwise knows: how they're spelled, and how they convert. The
// database holds the same table (private.unit_table) and the same rules
// (private.unit_parts); supabase/tests/blank-number-checks.test.mjs checks
// that they agree. Factors are exact, so 250 mL is 0.250 L with no rounding.
//
// Temperatures are here for their spellings only: a temperature never
// converts (0 °C isn't 0 K).
//
// Pure: runs on the server and in the browser.

export type UnitRow = {
  /** Units of the same kind convert to each other. */
  kind: string;
  /** How many of the kind's base unit (gram, liter, meter, second, mole, joule, 1/760 pascal…) one of these is. */
  factor: string;
  /** Written forms, where capitals matter ("mL" isn't "ML"). */
  symbols: string[];
  /** Spelled-out forms, in any capitals. */
  words: string[];
};

export const UNITS: UnitRow[] = [
  { kind: "mass", factor: "1", symbols: ["g"], words: ["gram", "grams"] },
  { kind: "mass", factor: "1000", symbols: ["kg"], words: ["kilogram", "kilograms"] },
  { kind: "mass", factor: "0.001", symbols: ["mg"], words: ["milligram", "milligrams"] },
  { kind: "mass", factor: "0.000001", symbols: ["µg", "mcg"], words: ["microgram", "micrograms"] },
  { kind: "mass", factor: "0.000000001", symbols: ["ng"], words: ["nanogram", "nanograms"] },
  { kind: "mass", factor: "453.59237", symbols: ["lb", "lbs"], words: ["pound", "pounds"] },
  { kind: "mass", factor: "28.349523125", symbols: ["oz"], words: ["ounce", "ounces"] },
  { kind: "volume", factor: "1", symbols: ["L", "l", "dm3"], words: ["liter", "liters", "litre", "litres", "cubic decimeter", "cubic decimeters", "cubic decimetre", "cubic decimetres"] },
  { kind: "volume", factor: "0.001", symbols: ["mL", "ml", "cm3", "cc"], words: ["milliliter", "milliliters", "millilitre", "millilitres", "cubic centimeter", "cubic centimeters", "cubic centimetre", "cubic centimetres"] },
  { kind: "volume", factor: "0.000001", symbols: ["µL", "µl"], words: ["microliter", "microliters", "microlitre", "microlitres"] },
  { kind: "volume", factor: "0.1", symbols: ["dL", "dl"], words: ["deciliter", "deciliters", "decilitre", "decilitres"] },
  { kind: "volume", factor: "1000", symbols: ["m3"], words: ["cubic meter", "cubic meters", "cubic metre", "cubic metres"] },
  { kind: "length", factor: "1", symbols: ["m"], words: ["meter", "meters", "metre", "metres"] },
  { kind: "length", factor: "1000", symbols: ["km"], words: ["kilometer", "kilometers", "kilometre", "kilometres"] },
  { kind: "length", factor: "0.1", symbols: ["dm"], words: ["decimeter", "decimeters", "decimetre", "decimetres"] },
  { kind: "length", factor: "0.01", symbols: ["cm"], words: ["centimeter", "centimeters", "centimetre", "centimetres"] },
  { kind: "length", factor: "0.001", symbols: ["mm"], words: ["millimeter", "millimeters", "millimetre", "millimetres"] },
  { kind: "length", factor: "0.000001", symbols: ["µm"], words: ["micrometer", "micrometers", "micrometre", "micrometres"] },
  { kind: "length", factor: "0.000000001", symbols: ["nm"], words: ["nanometer", "nanometers", "nanometre", "nanometres"] },
  { kind: "length", factor: "0.000000000001", symbols: ["pm"], words: ["picometer", "picometers", "picometre", "picometres"] },
  { kind: "length", factor: "0.0000000001", symbols: ["Å"], words: ["angstrom", "angstroms"] },
  { kind: "length", factor: "0.0254", symbols: ["in"], words: ["inch", "inches"] },
  { kind: "length", factor: "0.3048", symbols: ["ft"], words: ["foot", "feet"] },
  { kind: "area", factor: "1", symbols: ["m2"], words: ["square meter", "square meters", "square metre", "square metres"] },
  { kind: "area", factor: "0.0001", symbols: ["cm2"], words: ["square centimeter", "square centimeters", "square centimetre", "square centimetres"] },
  { kind: "area", factor: "0.000001", symbols: ["mm2"], words: ["square millimeter", "square millimeters", "square millimetre", "square millimetres"] },
  { kind: "area", factor: "1000000", symbols: ["km2"], words: ["square kilometer", "square kilometers", "square kilometre", "square kilometres"] },
  { kind: "time", factor: "1", symbols: ["s", "sec"], words: ["second", "seconds"] },
  { kind: "time", factor: "60", symbols: ["min"], words: ["minute", "minutes"] },
  { kind: "time", factor: "3600", symbols: ["h", "hr", "hrs"], words: ["hour", "hours"] },
  { kind: "time", factor: "86400", symbols: ["d"], words: ["day", "days"] },
  { kind: "time", factor: "0.001", symbols: ["ms"], words: ["millisecond", "milliseconds"] },
  { kind: "time", factor: "0.000001", symbols: ["µs"], words: ["microsecond", "microseconds"] },
  { kind: "time", factor: "0.000000001", symbols: ["ns"], words: ["nanosecond", "nanoseconds"] },
  { kind: "time squared", factor: "1", symbols: ["s2"], words: ["second squared", "seconds squared"] },
  { kind: "amount", factor: "1", symbols: ["mol"], words: ["mole", "moles"] },
  { kind: "amount", factor: "0.001", symbols: ["mmol"], words: ["millimole", "millimoles"] },
  { kind: "amount", factor: "0.000001", symbols: ["µmol"], words: ["micromole", "micromoles"] },
  { kind: "amount", factor: "1000", symbols: ["kmol"], words: ["kilomole", "kilomoles"] },
  { kind: "amount/volume", factor: "1", symbols: ["M"], words: ["molar"] },
  { kind: "amount/volume", factor: "0.001", symbols: ["mM"], words: ["millimolar"] },
  { kind: "amount/volume", factor: "0.000001", symbols: ["µM"], words: ["micromolar"] },
  { kind: "energy", factor: "1", symbols: ["J"], words: ["joule", "joules"] },
  { kind: "energy", factor: "1000", symbols: ["kJ"], words: ["kilojoule", "kilojoules"] },
  { kind: "energy", factor: "1000000", symbols: ["MJ"], words: ["megajoule", "megajoules"] },
  { kind: "energy", factor: "4.184", symbols: ["cal"], words: ["calorie", "calories"] },
  { kind: "energy", factor: "4184", symbols: ["kcal"], words: ["kilocalorie", "kilocalories"] },
  { kind: "energy", factor: "0.0000000000000000001602176634", symbols: ["eV"], words: ["electronvolt", "electronvolts", "electron volt", "electron volts"] },
  { kind: "pressure", factor: "760", symbols: ["Pa"], words: ["pascal", "pascals"] },
  { kind: "pressure", factor: "76000", symbols: ["hPa"], words: ["hectopascal", "hectopascals"] },
  { kind: "pressure", factor: "760000", symbols: ["kPa"], words: ["kilopascal", "kilopascals"] },
  { kind: "pressure", factor: "77007000", symbols: ["atm"], words: ["atmosphere", "atmospheres"] },
  { kind: "pressure", factor: "101325", symbols: ["mmHg", "mm Hg", "torr", "Torr"], words: [] },
  { kind: "pressure", factor: "76000000", symbols: ["bar"], words: [] },
  { kind: "pressure", factor: "76000", symbols: ["mbar"], words: ["millibar", "millibars"] },
  { kind: "force", factor: "1", symbols: ["N"], words: ["newton", "newtons"] },
  { kind: "force", factor: "1000", symbols: ["kN"], words: ["kilonewton", "kilonewtons"] },
  { kind: "power", factor: "1", symbols: ["W"], words: ["watt", "watts"] },
  { kind: "power", factor: "1000", symbols: ["kW"], words: ["kilowatt", "kilowatts"] },
  { kind: "power", factor: "1000000", symbols: ["MW"], words: ["megawatt", "megawatts"] },
  { kind: "frequency", factor: "1", symbols: ["Hz", "s-1", "1/s"], words: ["hertz"] },
  { kind: "frequency", factor: "1000", symbols: ["kHz"], words: ["kilohertz", "kilohertzs"] },
  { kind: "frequency", factor: "1000000", symbols: ["MHz"], words: ["megahertz", "megahertzs"] },
  { kind: "frequency", factor: "1000000000", symbols: ["GHz"], words: ["gigahertz", "gigahertzs"] },
  { kind: "voltage", factor: "1", symbols: ["V"], words: ["volt", "volts"] },
  { kind: "voltage", factor: "0.001", symbols: ["mV"], words: ["millivolt", "millivolts"] },
  { kind: "current", factor: "1", symbols: ["A"], words: ["amp", "amps", "ampere", "amperes"] },
  { kind: "current", factor: "0.001", symbols: ["mA"], words: ["milliamp", "milliamps", "milliampere", "milliamperes"] },
  { kind: "celsius", factor: "1", symbols: ["°C", "C", "ºC"], words: ["degree celsius", "degrees celsius", "celsius", "degree c", "degrees c"] },
  { kind: "kelvin", factor: "1", symbols: ["K"], words: ["kelvin", "kelvins"] },
  { kind: "fahrenheit", factor: "1", symbols: ["°F", "F", "ºF"], words: ["degree fahrenheit", "degrees fahrenheit", "fahrenheit", "degrees f"] },
];

const SUPERSCRIPT: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-" };

/** One way to write a unit: small raised numbers and ^ as plain ones, one micro sign, "per" as "/", a dot between units as a space. */
export const unitText = (t: string) =>
  t
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]/g, (c) => SUPERSCRIPT[c])
    .replace(/\^/g, "")
    .replace(/[−–]/g, "-")
    .replace(/μ/g, "µ")
    .replace(/[·⋅*]/g, " ")
    .replace(/\s+per\s+/gi, "/")
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s+/g, " ")
    .trim();

const single = (t: string) => UNITS.find((u) => u.symbols.includes(t) || u.words.includes(t.toLowerCase())) ?? null;

/** A unit's kind and size: top over bottom for one unit over another ("g/mol"). */
export type UnitParts = { kind: string; top: string; bottom: string };

/** Reads a unit, or one unit over another ("g/mol", "mol L⁻¹"). Null when STEMwise doesn't know it. */
export function unitParts(unit: string): UnitParts | null {
  const t = unitText(unit);
  const one = single(t);
  if (one) return { kind: one.kind, top: one.factor, bottom: "1" };
  // "mol L-1" is mol/L, and "g cm-3" is g/cm3.
  const m = /^([^/]+)\/([^/]+)$/.exec(t) ?? /^([^/ ]+) ([A-Za-zµÅ]+-[123])$/.exec(t);
  if (!m) return null;
  const top = single(m[1]);
  const bottom = single(m[2].replace(/-1$/, "").replace(/-([23])$/, "$1"));
  return top && bottom ? { kind: `${top.kind}/${bottom.kind}`, top: top.factor, bottom: bottom.factor } : null;
}
