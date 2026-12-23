// Words that are one or two letters apart but mean different things, mostly
// from chemistry and the other sciences. When a blank allows one typo,
// STEMwise suggests the others in the family for its "Never accept" list, so
// "sulfite" isn't taken as a typo of "sulfate".
//
// Pure: runs on the server and in the browser.

const FAMILIES: string[][] = [
  ["sulfate", "sulfite", "sulfide"],
  ["sulphate", "sulphite", "sulphide"],
  ["nitrate", "nitrite", "nitride"],
  ["phosphate", "phosphite", "phosphide"],
  ["chlorate", "chlorite", "chloride"],
  ["bromate", "bromite", "bromide"],
  ["iodate", "iodite", "iodide"],
  ["chlorine", "chloride"],
  ["bromine", "bromide"],
  ["iodine", "iodide"],
  ["fluorine", "fluoride"],
  ["sulfuric", "sulfurous"],
  ["nitric", "nitrous"],
  ["ferric", "ferrous"],
  ["cupric", "cuprous"],
  ["alkane", "alkene", "alkyne"],
  ["methane", "methene", "methyne"],
  ["ethane", "ethene", "ethyne"],
  ["propane", "propene", "propyne"],
  ["butane", "butene", "butyne"],
  ["pentane", "pentene", "pentyne"],
  ["hexane", "hexene", "hexyne"],
  ["heptane", "heptene", "heptyne"],
  ["octane", "octene", "octyne"],
  ["molarity", "molality"],
  ["molar", "molal"],
  ["absorption", "adsorption"],
  ["absorb", "adsorb"],
  ["cation", "anion"],
  ["cations", "anions"],
  ["fission", "fusion"],
  ["mitosis", "meiosis"],
  ["thymine", "thiamine"],
  ["glycogen", "glucagon"],
  ["ureter", "urethra"],
  ["ilium", "ileum"],
  ["afferent", "efferent"],
  ["affect", "effect"],
  ["concave", "convex"],
  ["intermolecular", "intramolecular"],
  ["hypotonic", "hypertonic"],
  ["magnesium", "manganese"],
];

/** The words that look like one in this answer but mean something else ("sodium sulfate": "sodium sulfite", "sodium sulfide"). */
export function lookAlikes(answers: string[]): string[] {
  const out = new Set<string>();
  const own = new Set(answers.map((a) => a.trim().toLowerCase()));
  for (const answer of answers) {
    const words = answer.trim().split(/\s+/);
    words.forEach((word, i) => {
      for (const family of FAMILIES) {
        if (!family.includes(word.toLowerCase())) continue;
        for (const other of family) {
          const full = words.map((w, j) => (j === i ? other : w)).join(" ");
          if (!own.has(full.toLowerCase())) out.add(full);
        }
      }
    });
  }
  return [...out].slice(0, 10);
}
