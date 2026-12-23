// Canvas question HTML → the plain text STEMwise questions use. The result is
// text, never HTML, so nothing in a question can run or load anything.
// The single-quiz import (lib/canvas-qti.ts) reads questions with this too,
// in the browser.

import { latexToText } from "./latex";

/**
 * Takes an ordinary picture found in the HTML (its src and alt as Canvas
 * wrote them) and gives the id of its marker line, or null to treat it as
 * media the text can't carry.
 */
export type PictureSink = (src: string, alt: string) => string | null;

export type PlainText = {
  text: string;
  /** A picture, video or other media was in it: the text alone may not make sense. */
  media: boolean;
  /** A formula that couldn't be written as text. */
  formula: boolean;
  warnings: string[];
};

const BLOCK = new Set(
  "p div li ul ol h1 h2 h3 h4 h5 h6 tr table thead tbody blockquote pre section article header footer figure figcaption dl dt dd".split(" "),
);
const WIDE = new Set(["p", "table", "pre"]);
const MEDIA = new Set(["img", "video", "audio", "iframe", "object", "embed", "svg", "canvas", "picture"]);
const HIDDEN = new Set(["script", "style", "template", "noscript", "head", "title", "textarea", "svg", "math", "object", "iframe", "video", "audio"]);

const pairs = (from: string, to: string) => Object.fromEntries([...from].map((c, i) => [c, [...to][i]]));
const SUP: Record<string, string> = pairs("0123456789+-−=()n", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ⁿ");
const SUB: Record<string, string> = pairs("0123456789+-−=()", "₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎");

/** "2+" as ²⁺; null when a character has no raised or lowered form. */
export function raise(text: string, kind: "sup" | "sub"): string | null {
  const map = kind === "sup" ? SUP : SUB;
  const chars = [...text.trim()];
  return chars.every((c) => c in map) ? chars.map((c) => map[c]).join("") : null;
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ensp: " ", emsp: " ", thinsp: " ", shy: "", zwj: "", zwnj: "",
  deg: "°", times: "×", divide: "÷", plusmn: "±", minus: "−", middot: "·", sdot: "⋅", bull: "•", hellip: "…", prime: "′", Prime: "″",
  ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", sbquo: "‚", bdquo: "„", laquo: "«", raquo: "»",
  larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔", rArr: "⇒", hArr: "⇔", asymp: "≈", ne: "≠", le: "≤", ge: "≥", equiv: "≡",
  infin: "∞", radic: "√", sum: "∑", prop: "∝", part: "∂", int: "∫", frac12: "½", frac14: "¼", frac34: "¾",
  sup1: "¹", sup2: "²", sup3: "³", micro: "µ", copy: "©", reg: "®", trade: "™", cent: "¢", pound: "£", euro: "€", sect: "§", para: "¶",
  Alpha: "Α", Beta: "Β", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", eta: "η", theta: "θ", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν",
  pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  eacute: "é", egrave: "è", aacute: "á", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", ouml: "ö", uuml: "ü", auml: "ä", aring: "å", Aring: "Å", ccedil: "ç",
};

export function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z][a-z0-9]{1,10});?/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = /^#x/i.test(body) ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "\ufffd";
    }
    return Object.hasOwn(ENTITIES, body) ? ENTITIES[body] : whole;
  });
}

export function attribute(source: string, name: string): string | null {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(source);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? "") : null;
}

/** A Canvas equation picture's LaTeX, or null for an ordinary picture. */
export function equationOf(attrs: string): string | null {
  const isEquation = /\bequation_image\b/.test(attribute(attrs, "class") ?? "") || /\/equation_images\//.test(attribute(attrs, "src") ?? "");
  if (!isEquation) return null;
  const written = attribute(attrs, "data-equation-content") ?? attribute(attrs, "title") ?? attribute(attrs, "alt")?.replace(/^\s*LaTeX:\s*/i, "");
  return written?.trim() || "";
}

/** Far more than any question needs; more would only keep the server busy. */
export const HTML_MAX = 100_000;

export function htmlToText(html: string, pictures?: PictureSink): PlainText {
  // Longer than every limit, so the question is listed as too long.
  if (html.length > HTML_MAX) return { text: "…".repeat(HTML_MAX), media: false, formula: false, warnings: [] };
  const warnings = new Set<string>();
  let media = false;
  let formula = false;
  // <sup> and <sub> collect their text on a stack, then are converted whole.
  type Level = { out: string; tag: "sup" | "sub" | null };
  const levels: Level[] = [{ out: "", tag: null }];
  const top = () => levels[levels.length - 1];

  const newline = (n: number) => {
    const level = top();
    if (level.tag) return;
    level.out = level.out.replace(/[ \t]+$/, "");
    const have = /\n*$/.exec(level.out)![0].length;
    if (level.out && have < n) level.out += "\n".repeat(n - have);
  };
  const write = (raw: string) => {
    const level = top();
    const text = raw.replace(/[\u200b\ufeff]/g, "").replace(/\s+/g, " ");
    level.out += level.out === "" || /\s$/.test(level.out) ? text.replace(/^ /, "") : text;
  };
  const endLevel = () => {
    const { out, tag } = levels.pop()!;
    const inner = out.trim();
    if (!inner) {
      if (/\s/.test(out)) top().out += " ";
      return;
    }
    const converted = raise(inner, tag!);
    if (converted === null) warnings.add("Some raised or lowered text is written as ^(…) or _(…)");
    top().out += converted ?? `${tag === "sup" ? "^" : "_"}(${inner})`;
  };
  /** Formulas typed as \( … \) in the text itself. */
  const inlineMath = (text: string) =>
    text.replace(/\\\(([\s\S]{1,2000}?)\\\)|\\\[([\s\S]{1,2000}?)\\\]/g, (_, a?: string, b?: string) => {
      const plain = latexToText(a ?? b ?? "");
      if (plain === null) formula = true;
      else warnings.add("A formula was written as text");
      return plain ?? "";
    });

  let cell = false;
  let at = 0;
  const lower = html.toLowerCase();
  while (at < html.length) {
    const open = html.indexOf("<", at);
    if (open !== at) write(inlineMath(decodeEntities(html.slice(at, open < 0 ? html.length : open))));
    if (open < 0) break;
    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);
      at = end < 0 ? html.length : end + 3;
      continue;
    }
    const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)/.exec(html.slice(open, open + 40));
    if (!m) {
      // "x < 5" typed as it is.
      write("<");
      at = open + 1;
      continue;
    }
    let end = open + m[0].length;
    let quote = "";
    for (; end < html.length; end += 1) {
      const ch = html[end];
      if (quote) {
        if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === ">") break;
    }
    const attrs = html.slice(open + m[0].length, end);
    const closing = m[1] === "/";
    const tag = m[2].toLowerCase();
    at = Math.min(end + 1, html.length);

    if (!closing && tag === "img") {
      const latex = equationOf(attrs);
      if (latex === null) {
        // No file at all shows nothing in Canvas either (browser add-ons leave these behind).
        if (!(attribute(attrs, "src") ?? "").trim()) continue;
        // A picture on a line of its own (lib/question-pictures.ts), unless
        // it sits inside raised or lowered text, where a line can't go.
        const id = pictures && levels.length === 1 ? pictures(attribute(attrs, "src") ?? "", attribute(attrs, "alt") ?? "") : null;
        if (id) {
          newline(1);
          top().out += `[[picture:${id}]]`;
          newline(1);
        } else media = true;
      } else {
        const plain = latex ? latexToText(latex) : null;
        if (plain === null) formula = true;
        else {
          write(plain);
          warnings.add("A formula was written as text");
        }
      }
      continue;
    }
    if (!closing && tag === "math") formula = true;
    else if (!closing && MEDIA.has(tag)) media = true;
    if (!closing && HIDDEN.has(tag)) {
      if (!attrs.trimEnd().endsWith("/")) {
        const stop = lower.indexOf(`</${tag}`, at);
        const after = stop < 0 ? -1 : html.indexOf(">", stop);
        at = after < 0 ? html.length : after + 1;
      }
      continue;
    }
    if (tag === "br") {
      const level = top();
      level.out = level.tag ? `${level.out} ` : `${level.out.replace(/[ \t]+$/, "")}\n`;
    } else if (tag === "sup" || tag === "sub") {
      if (!closing && levels.length < 20) levels.push({ out: "", tag });
      else if (closing && top().tag === tag) endLevel();
    } else if (tag === "td" || tag === "th") {
      if (!closing) {
        if (cell) top().out = `${top().out.trimEnd()} | `;
        cell = true;
      }
    } else if (BLOCK.has(tag)) {
      // Canvas wraps each table cell's text in a <p>: cells stay on one line.
      if (tag === "tr") cell = false;
      if (tag === "table") {
        cell = false;
        if (!closing) warnings.add("A table was written as plain text");
      }
      if (!(cell && (tag === "p" || tag === "div"))) newline(WIDE.has(tag) ? 2 : 1);
      if (tag === "li" && !closing) top().out += "• ";
    }
  }
  while (levels.length > 1) endLevel();
  const text = levels[0].out
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text, media, formula, warnings: [...warnings] };
}
