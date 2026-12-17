// Simple LaTeX → plain text: "\frac{18.0\text{ g}}{1\text{ mol}}" becomes
// "(18.0 g)/(1 mol)". Returns null for anything it doesn't know, so a formula
// is never brought over wrong.

const SYMBOLS: Record<string, string> = {
  times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓", approx: "≈", sim: "~", neq: "≠", ne: "≠", le: "≤", leq: "≤", ge: "≥", geq: "≥",
  equiv: "≡", propto: "∝", infty: "∞", rightarrow: "→", to: "→", longrightarrow: "→", leftarrow: "←", leftrightarrow: "↔",
  rightleftharpoons: "⇌", leftrightharpoons: "⇌", Rightarrow: "⇒", uparrow: "↑", downarrow: "↓", degree: "°", circ: "°", bullet: "•", ldots: "…", dots: "…", cdots: "…",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", eta: "η", theta: "θ", kappa: "κ", lambda: "λ", mu: "μ",
  nu: "ν", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  quad: " ", qquad: " ", space: " ", log: "log", ln: "ln", sin: "sin", cos: "cos", tan: "tan",
};
/** Commands whose argument is kept as it is. */
const PLAIN = new Set(["text", "mathrm", "textrm", "mathbf", "textbf", "mathit", "textit", "mathsf", "operatorname", "boldsymbol", "mbox", "rm", "underline"]);
const IGNORED = new Set(["left", "right", "big", "Big", "bigg", "Bigg", "displaystyle", "textstyle", "limits", "nolimits"]);

const UP: Record<string, string> = Object.fromEntries([..."0123456789+-−=()n"].map((c, i) => [c, [..."⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ⁿ"][i]]));
const DOWN: Record<string, string> = Object.fromEntries([..."0123456789+-−=()"].map((c, i) => [c, [..."₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎"][i]]));

class Unknown extends Error {}

export function latexToText(source: string): string | null {
  if (source.length > 4000) return null;
  let at = 0;

  const group = (depth: number): string => {
    while (source[at] === " ") at += 1;
    if (source[at] !== "{") {
      if (at >= source.length) throw new Unknown();
      if (source[at] === "\\") return command(depth);
      at += 1;
      return source[at - 1];
    }
    at += 1;
    const inner = run(depth + 1);
    if (source[at] !== "}") throw new Unknown();
    at += 1;
    return inner;
  };
  const wrap = (s: string) => (/^[\w.,%°]*$/.test(s) ? s : `(${s})`);

  const command = (depth: number): string => {
    at += 1; // the backslash
    const word = /^[a-zA-Z]+/.exec(source.slice(at, at + 40))?.[0];
    if (!word) {
      const ch = source[at] ?? "";
      at += 1;
      if (" ,;:!".includes(ch) && ch) return ch === "!" ? "" : " ";
      if ("%$#&_{}".includes(ch) && ch) return ch;
      if (ch === "\\") return "\n";
      throw new Unknown();
    }
    at += word.length;
    if (PLAIN.has(word)) return group(depth);
    if (IGNORED.has(word)) {
      // "\left." is an invisible bracket.
      if (source[at] === "." && (word === "left" || word === "right")) at += 1;
      return "";
    }
    if (word === "frac" || word === "dfrac" || word === "tfrac") {
      const a = group(depth).trim();
      const b = group(depth).trim();
      return `${wrap(a)}/${wrap(b)}`;
    }
    if (word === "sqrt") {
      if (source[at] === "[") throw new Unknown();
      return `√${wrap(group(depth).trim())}`;
    }
    if (Object.hasOwn(SYMBOLS, word)) return SYMBOLS[word];
    throw new Unknown();
  };

  const run = (depth: number): string => {
    if (depth > 30) throw new Unknown();
    let out = "";
    while (at < source.length) {
      const ch = source[at];
      if (ch === "}") break;
      if (ch === "{") out += group(depth);
      else if (ch === "\\") out += command(depth);
      else if (ch === "^" || ch === "_") {
        at += 1;
        const inner = group(depth).trim();
        const map = ch === "^" ? UP : DOWN;
        if (inner === "°") out += inner;
        else if (inner) out += [...inner].every((c) => c in map) ? [...inner].map((c) => map[c]).join("") : `${ch}(${inner})`;
      } else if (ch === "&" || ch === "$") throw new Unknown();
      else {
        out += ch === "~" ? " " : ch;
        at += 1;
      }
    }
    return out;
  };

  try {
    const text = run(0);
    if (at < source.length) return null; // a stray "}"
    const tidy = text.replace(/[ \t]+/g, " ").trim();
    return tidy || null;
  } catch (error) {
    if (error instanceof Unknown) return null;
    throw error;
  }
}
