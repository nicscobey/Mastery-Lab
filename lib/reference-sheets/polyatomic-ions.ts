// The common polyatomic ions reference sheet, transcribed from the teacher's
// classroom sheet (docs/reference-sheets/sources/polyatomic-ions.pdf), in its
// order. Formulas use the sheet's Unicode subscripts and superscripts; the
// sheet's charges use an en dash ("–1").

export type Ion = { name: string; formula: string; charge: string };

export const IONS: Ion[] = [
  { name: "Acetate", formula: "C₂H₃O₂⁻", charge: "–1" },
  { name: "Ammonium", formula: "NH₄⁺", charge: "+1" },
  { name: "Bicarbonate", formula: "HCO₃⁻", charge: "–1" },
  { name: "Carbonate", formula: "CO₃²⁻", charge: "–2" },
  { name: "Chlorate", formula: "ClO₃⁻", charge: "–1" },
  { name: "Chlorite", formula: "ClO₂⁻", charge: "–1" },
  { name: "Chromate", formula: "CrO₄²⁻", charge: "–2" },
  { name: "Cyanide", formula: "CN⁻", charge: "–1" },
  { name: "Dichromate", formula: "Cr₂O₇²⁻", charge: "–2" },
  { name: "Hydroxide", formula: "OH⁻", charge: "–1" },
  { name: "Hypochlorite", formula: "ClO⁻", charge: "–1" },
  { name: "Nitrate", formula: "NO₃⁻", charge: "–1" },
  { name: "Nitrite", formula: "NO₂⁻", charge: "–1" },
  { name: "Perchlorate", formula: "ClO₄⁻", charge: "–1" },
  { name: "Permanganate", formula: "MnO₄⁻", charge: "–1" },
  { name: "Phosphate", formula: "PO₄³⁻", charge: "–3" },
  { name: "Phosphite", formula: "PO₃³⁻", charge: "–3" },
  { name: "Sulfate", formula: "SO₄²⁻", charge: "–2" },
  { name: "Sulfite", formula: "SO₃²⁻", charge: "–2" },
];

const SUB = "₀₁₂₃₄₅₆₇₈₉";
const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹";

export type FormulaPart = { text: string; shift: "base" | "sub" | "super" };

/** Splits a formula into runs of plain, subscript and superscript text, as plain characters. */
export function formulaParts(formula: string): FormulaPart[] {
  const parts: FormulaPart[] = [];
  for (const ch of formula) {
    let shift: FormulaPart["shift"] = "base";
    let text = ch;
    if (SUB.includes(ch)) {
      shift = "sub";
      text = String(SUB.indexOf(ch));
    } else if (SUP.includes(ch)) {
      shift = "super";
      text = String(SUP.indexOf(ch));
    } else if (ch === "⁺") {
      shift = "super";
      text = "+";
    } else if (ch === "⁻") {
      shift = "super";
      text = "−";
    }
    const last = parts[parts.length - 1];
    if (last && last.shift === shift) last.text += text;
    else parts.push({ text, shift });
  }
  return parts;
}
