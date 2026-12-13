// The student calculator's arithmetic (docs/one-page-builder-design.md §10.1):
// a small parser of our own (no eval). Pure functions: safe for client
// components, and unit-tested in lib/test/calculator.test.ts.
//
// What it reads, typed or from the keys:
// - numbers: 12, 0.5, .5, 6.022E23 (E or e followed by digits: × 10ⁿ; the EE
//   key types E), 1.5E-3;
// - + − × ÷ (also - * /), ^ (powers, right to left: 2^3^2 = 2^9), % after a
//   number (÷ 100), parentheses, and a leading or inner minus (−2^2 = −4);
// - sin cos tan, asin acos atan (2nd sin…), log (base 10), ln, √ or sqrt,
//   10^ and e^ (the 10ˣ and eˣ keys), x² (types ^2);
// - π (or pi), e, and Ans (the last answer);
// - a number, ) or a constant right before (, a function or a constant
//   multiplies: 2π, 3(4+1), 2sin(30).
// Angles are in degrees unless `mode` is "rad". Results keep full precision;
// the display shows 10 significant figures (formatResult) and never rounds to
// the question's sig figs.

export type AngleMode = "deg" | "rad";
export type CalcResult = { ok: true; value: number } | { ok: false; error: string };

type Token =
  | { kind: "num"; value: number }
  | { kind: "op"; op: "+" | "-" | "*" | "/" | "^" | "%" }
  | { kind: "lparen" }
  | { kind: "rparen" }
  | { kind: "fn"; name: Fn }
  | { kind: "const"; name: "pi" | "e" | "ans" };

type Fn = "sin" | "cos" | "tan" | "asin" | "acos" | "atan" | "log" | "ln" | "sqrt";
const FUNCTIONS: Fn[] = ["asin", "acos", "atan", "sin", "cos", "tan", "log", "ln", "sqrt"];

class CalcError extends Error {}

function tokenize(text: string): Token[] {
  const s = text
    .replace(/[×·]/g, "*")
    .replace(/÷/g, "/")
    .replace(/[−–]/g, "-")
    .replace(/√/g, "sqrt")
    .replace(/π/g, "pi")
    .replace(/²/g, "^2")
    .replace(/³/g, "^3");
  const out: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i += 1;
      continue;
    }
    // A number, with an optional exponent: 6.022E23, 1.5e-3, 1E+5.
    const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(s.slice(i));
    if (num) {
      // "2e" alone (no digits after E) is 2 × e: leave the e for the constant.
      out.push({ kind: "num", value: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    if ("+-*/^%".includes(c)) {
      out.push({ kind: "op", op: c as "+" | "-" | "*" | "/" | "^" | "%" });
      i += 1;
      continue;
    }
    if (c === "(" || c === "[") {
      out.push({ kind: "lparen" });
      i += 1;
      continue;
    }
    if (c === ")" || c === "]") {
      out.push({ kind: "rparen" });
      i += 1;
      continue;
    }
    const word = /^[a-zA-Z]+/.exec(s.slice(i));
    if (word) {
      let w = word[0].toLowerCase();
      // Words run together ("sinpi", "2epi") are read greedily, one known name at a time.
      while (w.length > 0) {
        const fn = FUNCTIONS.find((f) => w.startsWith(f));
        if (fn) {
          out.push({ kind: "fn", name: fn });
          w = w.slice(fn.length);
        } else if (w.startsWith("ans")) {
          out.push({ kind: "const", name: "ans" });
          w = w.slice(3);
        } else if (w.startsWith("pi")) {
          out.push({ kind: "const", name: "pi" });
          w = w.slice(2);
        } else if (w.startsWith("e")) {
          out.push({ kind: "const", name: "e" });
          w = w.slice(1);
        } else {
          throw new CalcError(`Unknown: ${word[0]}`);
        }
      }
      i += word[0].length;
      continue;
    }
    throw new CalcError(`Can't read "${c}"`);
  }
  // Implicit multiplication: 2π, 3(4), (2)(3), 2sin(30), π2 is not allowed (reads as π × 2).
  const withTimes: Token[] = [];
  for (const t of out) {
    const prev = withTimes[withTimes.length - 1];
    const prevEnds = prev && (prev.kind === "num" || prev.kind === "rparen" || prev.kind === "const" || (prev.kind === "op" && prev.op === "%"));
    const nextStarts = t.kind === "num" || t.kind === "lparen" || t.kind === "fn" || t.kind === "const";
    if (prevEnds && nextStarts) withTimes.push({ kind: "op", op: "*" });
    withTimes.push(t);
  }
  return withTimes;
}

/**
 * Evaluates `text`. `ans`: the last answer (Ans). Errors are short sentences
 * for the student ("Check the parentheses.").
 */
export function evaluate(text: string, { mode = "deg", ans = 0 }: { mode?: AngleMode; ans?: number } = {}): CalcResult {
  if (text.trim() === "") return { ok: false, error: "Type a calculation." };
  let tokens: Token[];
  try {
    tokens = tokenize(text);
  } catch (e) {
    return { ok: false, error: e instanceof CalcError ? e.message : "Can't read that." };
  }
  let pos = 0;
  const peek = () => tokens[pos];
  const toRad = (x: number) => (mode === "deg" ? (x * Math.PI) / 180 : x);
  const fromRad = (x: number) => (mode === "deg" ? (x * 180) / Math.PI : x);

  // expr := term (("+" | "-") term)*
  function expr(): number {
    let v = term();
    for (let t = peek(); t && t.kind === "op" && (t.op === "+" || t.op === "-"); t = peek()) {
      pos += 1;
      const r = term();
      v = t.op === "+" ? v + r : v - r;
    }
    return v;
  }
  // term := unary (("*" | "/") unary)*
  function term(): number {
    let v = unary();
    for (let t = peek(); t && t.kind === "op" && (t.op === "*" || t.op === "/"); t = peek()) {
      pos += 1;
      const r = unary();
      if (t.op === "/" && r === 0) throw new CalcError("Can't divide by zero.");
      v = t.op === "*" ? v * r : v / r;
    }
    return v;
  }
  // unary := ("-" | "+") unary | power   (so −2^2 = −4)
  function unary(): number {
    const t = peek();
    if (t && t.kind === "op" && (t.op === "-" || t.op === "+")) {
      pos += 1;
      const v = unary();
      return t.op === "-" ? -v : v;
    }
    return power();
  }
  // power := postfix ("^" unary)?   (right to left; 2^-1 works)
  function power(): number {
    const base = postfix();
    const t = peek();
    if (t && t.kind === "op" && t.op === "^") {
      pos += 1;
      return base ** unary();
    }
    return base;
  }
  // postfix := primary "%"*
  function postfix(): number {
    let v = primary();
    for (let t = peek(); t && t.kind === "op" && t.op === "%"; t = peek()) {
      pos += 1;
      v /= 100;
    }
    return v;
  }
  function primary(): number {
    const t = peek();
    if (!t) throw new CalcError("It ends too soon.");
    pos += 1;
    if (t.kind === "num") return t.value;
    if (t.kind === "const") return t.name === "pi" ? Math.PI : t.name === "e" ? Math.E : ans;
    if (t.kind === "lparen") {
      const v = expr();
      // A missing ) at the very end is forgiven: "sin(30" works.
      if (peek()?.kind === "rparen") pos += 1;
      else if (peek()) throw new CalcError("Check the parentheses.");
      return v;
    }
    if (t.kind === "fn") {
      // sin 30 and sin(30) both work; sin 30 + 1 is sin(30) + 1.
      const arg = peek()?.kind === "lparen" ? primary() : power();
      switch (t.name) {
        case "sin":
          return Math.sin(toRad(arg));
        case "cos":
          return Math.cos(toRad(arg));
        case "tan": {
          if (mode === "deg" && Math.abs(((arg % 180) + 180) % 180 - 90) < 1e-12) throw new CalcError("tan isn't defined there.");
          return Math.tan(toRad(arg));
        }
        case "asin":
        case "acos":
          if (arg < -1 || arg > 1) throw new CalcError(`${t.name === "asin" ? "sin⁻¹" : "cos⁻¹"} needs a number from −1 to 1.`);
          return fromRad(t.name === "asin" ? Math.asin(arg) : Math.acos(arg));
        case "atan":
          return fromRad(Math.atan(arg));
        case "log":
        case "ln":
          if (arg <= 0) throw new CalcError(`${t.name} needs a positive number.`);
          return t.name === "log" ? Math.log10(arg) : Math.log(arg);
        case "sqrt":
          if (arg < 0) throw new CalcError("√ needs a number that isn't negative.");
          return Math.sqrt(arg);
      }
    }
    throw new CalcError("Check the operators.");
  }

  try {
    const value = expr();
    if (pos < tokens.length) throw new CalcError(tokens[pos].kind === "rparen" ? "Check the parentheses." : "Check the operators.");
    if (!Number.isFinite(value)) return { ok: false, error: "That number is too big." };
    // Clean sin(180) = 1.2e-16 and the like to 0.
    return { ok: true, value: Math.abs(value) < 1e-13 ? 0 : value };
  } catch (e) {
    return { ok: false, error: e instanceof CalcError ? e.message : "Can't work that out." };
  }
}

/**
 * The display: up to 10 significant figures, trailing zeros dropped;
 * E notation (6.022E23) for very large or small numbers. Never rounded to the
 * question's sig figs.
 */
export function formatResult(value: number): string {
  if (value === 0) return "0";
  const abs = Math.abs(value);
  if (abs >= 1e10 || abs < 1e-6) {
    const [mantissa, exponent] = value.toExponential(9).split("e");
    return `${mantissa.replace(/\.?0+$/, "")}E${Number(exponent)}`;
  }
  return String(Number(value.toPrecision(10)));
}

// Keys (§10.1) ---------------------------------------------------------------------

/** A key: what it shows, what it types into the line (or does), and its label for screen readers. */
export type CalcKey = { label: string; insert?: string; action?: "clear" | "back" | "equals" | "second" | "negate"; aria: string; wide?: boolean };

const digit = (d: string): CalcKey => ({ label: d, insert: d, aria: d });

export const BASIC_KEYS: CalcKey[] = [
  { label: "AC", action: "clear", aria: "Clear" },
  { label: "⌫", action: "back", aria: "Delete" },
  { label: "%", insert: "%", aria: "percent" },
  { label: "÷", insert: "÷", aria: "divided by" },
  digit("7"), digit("8"), digit("9"),
  { label: "×", insert: "×", aria: "times" },
  digit("4"), digit("5"), digit("6"),
  { label: "−", insert: "−", aria: "minus" },
  digit("1"), digit("2"), digit("3"),
  { label: "+", insert: "+", aria: "plus" },
  { label: "√", insert: "√(", aria: "square root" },
  digit("0"),
  { label: ".", insert: ".", aria: "decimal point" },
  { label: "=", action: "equals", aria: "equals" },
];

/**
 * Scientific keys, five to a row; `second` swaps sin/cos/tan for their
 * inverses and log/ln for 10ˣ/eˣ.
 */
export function scientificKeys(second: boolean): CalcKey[] {
  return [
    { label: "2nd", action: "second", aria: second ? "Second functions on" : "Second functions" },
    second ? { label: "sin⁻¹", insert: "asin(", aria: "inverse sine" } : { label: "sin", insert: "sin(", aria: "sine" },
    second ? { label: "cos⁻¹", insert: "acos(", aria: "inverse cosine" } : { label: "cos", insert: "cos(", aria: "cosine" },
    second ? { label: "tan⁻¹", insert: "atan(", aria: "inverse tangent" } : { label: "tan", insert: "tan(", aria: "tangent" },
    { label: "π", insert: "π", aria: "pi" },
    { label: "x²", insert: "^2", aria: "squared" },
    { label: "√", insert: "√(", aria: "square root" },
    { label: "xʸ", insert: "^", aria: "to the power" },
    second ? { label: "10ˣ", insert: "10^(", aria: "10 to the power" } : { label: "log", insert: "log(", aria: "log base 10" },
    second ? { label: "eˣ", insert: "e^(", aria: "e to the power" } : { label: "ln", insert: "ln(", aria: "natural log" },
    { label: "EE", insert: "E", aria: "times 10 to the power" },
    { label: "(", insert: "(", aria: "open parenthesis" },
    { label: ")", insert: ")", aria: "close parenthesis" },
    { label: "Ans", insert: "Ans", aria: "last answer" },
    { label: "(−)", action: "negate", aria: "negative" },
    digit("7"), digit("8"), digit("9"),
    { label: "⌫", action: "back", aria: "Delete" },
    { label: "AC", action: "clear", aria: "Clear" },
    digit("4"), digit("5"), digit("6"),
    { label: "×", insert: "×", aria: "times" },
    { label: "÷", insert: "÷", aria: "divided by" },
    digit("1"), digit("2"), digit("3"),
    { label: "+", insert: "+", aria: "plus" },
    { label: "−", insert: "−", aria: "minus" },
    { ...digit("0"), wide: true },
    { label: ".", insert: ".", aria: "decimal point" },
    { label: "=", action: "equals", aria: "equals", wide: true },
  ];
}

/**
 * TI-84 style, right after = shows a result: an operator (+ − × ÷ ^ %, and
 * the x² and xʸ keys, which insert "^2" and "^") goes on from the answer, so
 * the new line starts "Ans"; anything else (a digit, a function, a
 * parenthesis, π, Ans, EE) starts a fresh line. Typed "*", "/" and "-" count
 * as operators too. (−), the negative sign, starts a fresh line: the caller
 * passes it as a number's sign, not through here.
 */
export function continuesFromAnswer(text: string): boolean {
  return /^[+\-−×÷*/^%]/.test(text);
}

/** The new line when `text` is the first thing entered after =. */
export function lineAfterResult(text: string): string {
  return continuesFromAnswer(text) ? `Ans${text}` : text;
}

/** The last 10 calculations, newest first. */
export const HISTORY_SIZE = 10;
export function pushHistory<T>(history: T[], entry: T): T[] {
  return [entry, ...history].slice(0, HISTORY_SIZE);
}
