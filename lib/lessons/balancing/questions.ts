import { checkCoefficients, equationText, parseEquation } from "../equations";
import type { Checked, FinalQuestion, LessonQuestions, WhyPrompt } from "../types";

// The six end questions of the balancing equations lesson, with every version
// of each. The answers are here, so this file stays on the server.
//
// Not used here, on purpose: the equations in the class notes, problem sets
// and extra practice for this topic, the ones scored in the balancing lab,
// and the ones this lesson practices with.

const whole = (v: unknown) => (typeof v === "string" && /^\s*\d{1,3}\s*$/.test(v) ? Number(v) : NaN);
const wholes = (v: unknown, count: number) => (Array.isArray(v) && v.length === count ? v.map(whole) : []);
const result = (right: boolean, skill: string, gave: string, reveal: Record<string, unknown>): Checked => ({ right, missed: right ? [] : [skill], gave, reveal: { ...reveal, right } });

/** Count each element in a formula with a coefficient. */
function count(formula: string, atoms: [string, number][], why: string): FinalQuestion {
  const sum = `{${formula}}: ${atoms.map(([e, n]) => `${n} {${e}}`).join(", ")}`;
  return {
    id: `count.${formula.toLowerCase().replace(/[()]/g, "-").replace(/-+/g, "-").replace(/-$/, "")}`,
    skill: "paren",
    title: `Count the atoms in {${formula}}`,
    answer: atoms.map(([e, n]) => `${n} ${e}`).join(", "),
    view: {
      h: `Count the atoms in {${formula}}`,
      st: {
        w: "fill",
        ask: "How many atoms of each element?",
        html: atoms.map(([e], k) => `<span class="cof">{${e}} #${k}</span>`).join(" &nbsp; "),
        labels: atoms.map(([e]) => `${e} atoms`),
      },
    },
    check(a) {
      const v = wholes(a.values, atoms.length);
      if (!v.length || v.some(Number.isNaN)) return null;
      const marks = v.map((n, k) => n === atoms[k][1]);
      const off = atoms.filter((_, k) => !marks[k]).map(([e]) => `{${e}}`);
      return result(marks.every(Boolean), "paren", atoms.map(([e], k) => `${v[k]} ${e}`).join(", "), { marks, message: off.length ? `Check ${off.join(" and ")}.` : "", why, sum });
    },
  };
}

/** Is it balanced, and if not, which element is off? */
function whichIsOff(id: string, equation: string, elements: string[], off: string | null, why: string, notes: Record<string, string>): FinalQuestion {
  const options = [...elements.map((e) => `{${e}}`), "They all match"];
  const right = off === null ? elements.length : elements.indexOf(off);
  return choice(`check.${id}`, "check", "Is this equation balanced?", equation, "Count on paper. Which element doesn't match?", options, right, why, off === null ? "It's <b>balanced</b>." : `{${off}} doesn't match, so it's <b>not balanced</b>.`, elements.map((e) => notes[e] ?? "").concat(notes.all ?? ""));
}

function choice(id: string, skill: string, h: string, eq: string | null, ask: string, options: string[], right: number, why: string, sum: string, notes: string[], ex?: WhyPrompt): FinalQuestion {
  return {
    id,
    skill,
    title: eq ? `${h} {${eq}}` : h,
    answer: options[right],
    view: { h, ...(eq ? { eq } : {}), st: { w: "pick", ask, opts: options } },
    check(a) {
      const n = a.choice;
      if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n >= options.length) return null;
      return result(n === right, skill, options[n], { message: n === right ? "" : notes[n], why, sum });
    },
    why: ex,
  };
}

/** Type every coefficient. */
function balance(id: string, skill: string, equation: string, answer: number[], how: string, units: string[] = []): FinalQuestion {
  const eq = parseEquation(equation, units);
  return {
    id: `balance.${id}`,
    skill,
    title: `Balance {${equation}}`,
    answer: `{${equationText(equation, answer)}}`,
    view: { h: "Balance this equation", st: { w: "bal", ask: "Type every coefficient.", L: equation, units } },
    check(a) {
      const v = wholes(a.values, answer.length);
      if (!v.length || v.some((n) => !(n > 0))) return null;
      const got = checkCoefficients(eq, v, answer);
      return result(got.ok, skill, `{${equationText(equation, v)}}`, { message: got.ok ? "" : got.message, only: !got.ok && got.reducible, why: `${how} So it's {${equationText(equation, answer)}}.`, sum: `{${equationText(equation, answer)}}`, values: answer });
    },
  };
}

/** A subscript was changed to make the atoms match. Find the right equation, then say why the other one is wrong. */
function changedSubscript(o: { id: string; who: string; wrong: string; made: string; product: string; name: string; options: [string, string][]; right: number; why: string }): FinalQuestion {
  const small = (f: string) => f.replace(/\d/g, (d) => String.fromCharCode(0x2080 + Number(d)));
  const names = [o.made, o.product].flatMap((f) => [f, small(f)]).map((f) => f.toLowerCase());
  const q = choice(`subscript.${o.id}`, "sub", `${o.who} wrote {${o.wrong}}, but the real product is {${o.product}}`, null, "Which one is balanced the right way?", o.options.map(([x]) => `{${x}}`), o.right, o.why, `{${o.options[o.right][0]}}`, o.options.map(([, note]) => note), {
    who: o.who,
    did: `The product is {${o.product}}. ${o.who} changed it to {${o.made}}, so that {${o.wrong}} would match.`,
    model: `${o.who} changed a subscript, and that makes a different substance. The product has to stay {${o.product}}. You can only change coefficients, because they change how much there is, not what it is.`,
    key: `subscript|small|little|formula|substance|different|chemical|compound|coefficient|big number|in front|product|not the same|something else|${names.join("|")}`,
    nudge: `Say which number ${o.who} changed, or what that does to the product.`,
    start: `${o.who} can't do that because ...`,
  });
  const say = `${o.who}'s atoms match, but the real product is ${o.name}. Which equation is balanced the right way?`;
  return { ...q, view: { ...q.view, say } };
}

export const BALANCING_QUESTIONS: LessonQuestions = [
  [
    count("3(NH4)2SO4", [["N", 6], ["H", 24], ["S", 3], ["O", 12]], "N: 3 × 1 × 2 = <b>6</b>. H: 3 × 4 × 2 = <b>24</b>. S: <b>3</b>. O: 3 × 4 = <b>12</b>."),
    count("2Ca3(PO4)2", [["Ca", 6], ["P", 4], ["O", 16]], "Ca: 2 × 3 = <b>6</b>. P: 2 × 1 × 2 = <b>4</b>. O: 2 × 4 × 2 = <b>16</b>."),
    count("4Fe(NO3)3", [["Fe", 4], ["N", 12], ["O", 36]], "Fe: <b>4</b>. N: 4 × 1 × 3 = <b>12</b>. O: 4 × 3 × 3 = <b>36</b>."),
    count("2(NH4)3PO4", [["N", 6], ["H", 24], ["P", 2], ["O", 8]], "N: 2 × 1 × 3 = <b>6</b>. H: 2 × 4 × 3 = <b>24</b>. P: <b>2</b>. O: 2 × 4 = <b>8</b>."),
    count("3Al2(SO4)3", [["Al", 6], ["S", 9], ["O", 36]], "Al: 3 × 2 = <b>6</b>. S: 3 × 1 × 3 = <b>9</b>. O: 3 × 4 × 3 = <b>36</b>."),
  ],
  [
    whichIsOff("h2s", "2H2S + 3O2 -> 2H2O + 2SO2", ["H", "S", "O"], null, "H: 4 and 4. S: 2 and 2. O: 3 × 2 = 6, and 2 + 4 = 6. It's <b>balanced</b>.", { H: "H is 2 × 2 = 4 on both sides.", S: "S is 2 on both sides.", O: "O is in both products, so add them." }),
    whichIsOff("c6h14", "2C6H14 + 18O2 -> 12CO2 + 14H2O", ["C", "H", "O"], "O", "C: 12 and 12. H: 28 and 28. O: 18 × 2 = 36, but 24 + 14 = 38. It's <b>not balanced</b>.", { C: "C is 2 × 6 = 12, and 12.", H: "H is 2 × 14 = 28, and 14 × 2 = 28.", all: "Check O again. It's in both products, so add them." }),
    whichIsOff("sio2", "SiO2 + 2C -> SiC + 2CO", ["Si", "O", "C"], "C", "Si: 1 and 1. O: 2 and 2. C: 2 on the left, but 1 + 2 = 3 on the right. It's <b>not balanced</b>.", { Si: "Si is 1 on both sides.", O: "O is 2 on both sides.", all: "Check C again. It's in both products, so add them." }),
    whichIsOff("mg2si", "Mg2Si + 4HCl -> 2MgCl2 + SiH4", ["Mg", "H", "Cl"], null, "Mg: 2 and 2. Si: 1 and 1. H: 4 and 4. Cl: 4, and 2 × 2 = 4. It's <b>balanced</b>.", { Mg: "Mg is 2 on both sides.", H: "H is 4 on both sides.", Cl: "Cl is 4 on the left, and 2 × 2 = 4 on the right." }),
    whichIsOff("fe3o4", "Fe3O4 + 4H2 -> 2Fe + 4H2O", ["Fe", "O", "H"], "Fe", "Fe: 3 on the left, but 2 on the right. O: 4 and 4. H: 8 and 8. It's <b>not balanced</b>.", { O: "O is 4 on both sides.", H: "H is 4 × 2 = 8 on both sides.", all: "Check Fe again. The small 3 counts Fe atoms." }),
  ],
  [
    balance("ca-alcl3", "lcm", "Ca + AlCl3 -> CaCl2 + Al", [3, 2, 3, 2], "Cl is 3 and 2, so make 6: 2 {AlCl3} and 3 {CaCl2}. Then 3 Ca and 2 Al."),
    balance("cr2o3-si", "lcm", "Cr2O3 + Si -> Cr + SiO2", [2, 3, 4, 3], "O is 3 and 2, so make 6: 2 {Cr2O3} and 3 {SiO2}. Then 4 Cr and 3 Si."),
    balance("albr3-cl2", "lcm", "AlBr3 + Cl2 -> AlCl3 + Br2", [2, 3, 2, 3], "Cl is 2 and 3, so make 6: 3 {Cl2} and 2 {AlCl3}. Then 2 {AlBr3} and 3 {Br2}."),
    balance("sb-cl2", "lcm", "Sb + Cl2 -> SbCl3", [2, 3, 2], "Cl is 2 and 3, so make 6: 3 {Cl2} and 2 {SbCl3}. Then 2 Sb."),
    balance("al-nicl2", "lcm", "Al + NiCl2 -> AlCl3 + Ni", [2, 3, 2, 3], "Cl is 2 and 3, so make 6: 3 {NiCl2} and 2 {AlCl3}. Then 2 Al and 3 Ni."),
  ],
  [
    balance("k3po4-cai2", "unit", "K3PO4 + CaI2 -> Ca3(PO4)2 + KI", [2, 3, 1, 6], "3 Ca, so 3 {CaI2}. 2 {PO4}, so 2 {K3PO4}. That's 6 K, so 6 {KI}.", ["PO4"]),
    balance("h2so4-feoh3", "water", "H2SO4 + Fe(OH)3 -> Fe2(SO4)3 + H2O", [3, 2, 1, 6], "2 Fe, so 2 {Fe(OH)3}. 3 {SO4}, so 3 {H2SO4}. Then 6 H and 6 OH make 6 {H2O}.", ["SO4", "OH"]),
    balance("naoh-fe2so43", "unit", "NaOH + Fe2(SO4)3 -> Fe(OH)3 + Na2SO4", [6, 1, 2, 3], "2 Fe, so 2 {Fe(OH)3}. That's 6 OH, so 6 {NaOH}. 3 {SO4}, so 3 {Na2SO4}.", ["SO4", "OH"]),
    balance("nh43po4-bano32", "unit", "(NH4)3PO4 + Ba(NO3)2 -> Ba3(PO4)2 + NH4NO3", [2, 3, 1, 6], "3 Ba, so 3 {Ba(NO3)2}. 2 {PO4}, so 2 {(NH4)3PO4}. That's 6 {NH4} and 6 {NO3}, so 6 {NH4NO3}.", ["NH4", "NO3", "PO4"]),
    balance("na2so4-alno33", "unit", "Na2SO4 + Al(NO3)3 -> Al2(SO4)3 + NaNO3", [3, 2, 1, 6], "2 Al, so 2 {Al(NO3)3}. 3 {SO4}, so 3 {Na2SO4}. That's 6 Na, so 6 {NaNO3}.", ["SO4", "NO3"]),
  ],
  [
    balance("c6h6", "odd", "C6H6 + O2 -> CO2 + H2O", [2, 15, 12, 6], "6 {CO2} and 3 {H2O} have 12 + 3 = 15 O. That's 15/2 {O2}, so double everything."),
    balance("c5h10", "odd", "C5H10 + O2 -> CO2 + H2O", [2, 15, 10, 10], "5 {CO2} and 5 {H2O} have 10 + 5 = 15 O. That's 15/2 {O2}, so double everything."),
    balance("c6h10", "odd", "C6H10 + O2 -> CO2 + H2O", [2, 17, 12, 10], "6 {CO2} and 5 {H2O} have 12 + 5 = 17 O. That's 17/2 {O2}, so double everything."),
    balance("c7h14", "odd", "C7H14 + O2 -> CO2 + H2O", [2, 21, 14, 14], "7 {CO2} and 7 {H2O} have 14 + 7 = 21 O. That's 21/2 {O2}, so double everything."),
    balance("c8h18", "odd", "C8H18 + O2 -> CO2 + H2O", [2, 25, 16, 18], "8 {CO2} and 9 {H2O} have 16 + 9 = 25 O. That's 25/2 {O2}, so double everything."),
  ],
  [
    changedSubscript({
      id: "li2o", who: "Leo", wrong: "Li + O2 -> LiO2", made: "LiO2", product: "Li2O", name: "lithium oxide", right: 2,
      options: [["2Li + O2 -> Li2O", "Count O: there are 2 on the left and 1 on the right."], ["2Li + O2 -> Li2O2", "The atoms match, but {Li2O2} is a different substance."], ["4Li + O2 -> 2Li2O", ""]],
      why: "{4Li + O2 -> 2Li2O} has 4 Li and 2 O on both sides, and the product is still {Li2O}.",
    }),
    changedSubscript({
      id: "hbr", who: "Noah", wrong: "H2 + Br2 -> H2Br2", made: "H2Br2", product: "HBr", name: "hydrogen bromide", right: 1,
      options: [["H2 + Br2 -> HBr", "Count H: there are 2 on the left and 1 on the right."], ["H2 + Br2 -> 2HBr", ""], ["2H2 + Br2 -> 2HBr", "Count H: there are 4 on the left and 2 on the right."]],
      why: "{H2 + Br2 -> 2HBr} has 2 H and 2 Br on both sides, and the product is still {HBr}.",
    }),
    changedSubscript({
      id: "zno", who: "Eva", wrong: "Zn + O2 -> ZnO2", made: "ZnO2", product: "ZnO", name: "zinc oxide", right: 0,
      options: [["2Zn + O2 -> 2ZnO", ""], ["Zn + O2 -> 2ZnO", "Count Zn: there is 1 on the left and 2 on the right."], ["2Zn + O2 -> Zn2O2", "The atoms match, but {Zn2O2} isn't the real product."]],
      why: "{2Zn + O2 -> 2ZnO} has 2 Zn and 2 O on both sides, and the product is still {ZnO}.",
    }),
    changedSubscript({
      id: "ali3", who: "Rosa", wrong: "Al + I2 -> AlI2", made: "AlI2", product: "AlI3", name: "aluminum iodide", right: 2,
      options: [["Al + I2 -> AlI3", "Count I: there are 2 on the left and 3 on the right."], ["Al + 3I2 -> 2AlI3", "Count Al: there is 1 on the left and 2 on the right."], ["2Al + 3I2 -> 2AlI3", ""]],
      why: "{2Al + 3I2 -> 2AlI3} has 2 Al and 6 I on both sides, and the product is still {AlI3}.",
    }),
    changedSubscript({
      id: "agcl", who: "Omar", wrong: "Ag + Cl2 -> AgCl2", made: "AgCl2", product: "AgCl", name: "silver chloride", right: 1,
      options: [["Ag + Cl2 -> 2AgCl", "Count Ag: there is 1 on the left and 2 on the right."], ["2Ag + Cl2 -> 2AgCl", ""], ["2Ag + Cl2 -> Ag2Cl2", "The atoms match, but {Ag2Cl2} isn't the real product."]],
      why: "{2Ag + Cl2 -> 2AgCl} has 2 Ag and 2 Cl on both sides, and the product is still {AgCl}.",
    }),
  ],
];
