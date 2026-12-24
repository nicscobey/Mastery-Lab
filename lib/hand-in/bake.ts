import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import type { Mark, MarkColor } from "@/lib/grader";

// "Download with comments" (docs/hand-in-grader-calendar-design.md, Part 2;
// docs/review/grader-student-view.md): a copy of the hand-in's PDF with the
// teacher's marks drawn on it (numbered pins, highlights, lines, boxes,
// text, ✓ and ✕) and a last page listing the score, the note and each
// numbered comment. The stored PDF never changes. Marks are fractions of the
// page as it's shown (a page can be turned with /Rotate), so each point is
// turned back to the page's own coordinates before drawing.

/** `score`: "3 / 4, Mostly", or empty. */
export type BakedRow = { title: string; score: string; comment: string };

export type BakeInfo = {
  title: string;
  /** "Ana Lopez", or null to leave the name off. */
  studentName: string | null;
  version: number;
  /** `total` null: graded with feedback alone. */
  score: { total: number | null; points: number; rubric: BakedRow[]; /** What the rubric gave, when the teacher made the score something else. */ gave: number | null } | null;
  note: string;
};

const COLORS: Record<MarkColor, ReturnType<typeof rgb>> = {
  red: rgb(0.86, 0.15, 0.15),
  blue: rgb(0.15, 0.39, 0.92),
  green: rgb(0.09, 0.64, 0.29),
};

type Pt = { x: number; y: number };

/** A point given as fractions of the page as shown → the page's own PDF coordinates. */
export function toPdf(page: { width: number; height: number; rotation: number }, f: Pt): Pt {
  const { width: W, height: H } = page;
  switch (((page.rotation % 360) + 360) % 360) {
    case 90:
      return { x: f.y * W, y: f.x * H };
    case 180:
      return { x: W - f.x * W, y: f.y * H };
    case 270:
      return { x: W - f.y * W, y: H - f.x * H };
    default:
      return { x: f.x * W, y: (1 - f.y) * H };
  }
}

// Science symbols the standard font lacks, in letters it has.
const SPELLED: Record<string, string> = {
  "✓": "v", "✔": "v", "✕": "x", "✗": "x", "✘": "x",
  "μ": "µ", "Ω": "Ohm", "Δ": "Delta", "δ": "delta", "λ": "lambda", "π": "pi", "θ": "theta",
  "α": "alpha", "β": "beta", "γ": "gamma", "Σ": "Sigma", "σ": "sigma", "ρ": "rho", "ε": "epsilon", "ν": "nu",
  "→": "->", "←": "<-", "↔": "<->", "⇌": "<=>", "≤": "<=", "≥": ">=", "≠": "!=", "≈": "~", "√": "sqrt",
  "⁰": "^0", "⁴": "^4", "⁵": "^5", "⁶": "^6", "⁷": "^7", "⁸": "^8", "⁹": "^9", "⁻": "^-", "⁺": "^+",
  "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9",
};

/** Text the standard font can draw: science symbols spelled out (see SPELLED), anything else "?". */
export function drawable(font: PDFFont, text: string): string {
  let out = "";
  for (const raw of text.replace(/\r/g, "")) {
    const ch = SPELLED[raw] ?? raw;
    if (ch === "\n") {
      out += ch;
      continue;
    }
    try {
      font.widthOfTextAtSize(ch, 10);
      out += ch;
    } catch {
      out += "?";
    }
  }
  return out;
}

/** Lines that fit a width. */
export function wrap(font: PDFFont, text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      // A word longer than the line is cut.
      let w = word;
      while (font.widthOfTextAtSize(w, size) > width && w.length > 1) {
        let cut = w.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(w.slice(0, cut), size) > width) cut--;
        lines.push(w.slice(0, cut));
        w = w.slice(cut);
      }
      line = w;
    }
    lines.push(line);
  }
  return lines;
}

const num = (n: number) => String(Math.round(n * 100) / 100);

export async function bakeMarks(pdf: Uint8Array | ArrayBuffer, marks: Mark[], info: BakeInfo): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdf);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();

  for (const m of marks) {
    const page = pages[m.page - 1];
    if (page) drawMark(page, m, font, bold);
  }

  // The comments page.
  const comments = marks.filter((m) => m.kind === "comment").sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  const W = 612;
  const H = 792;
  const margin = 54;
  let page = doc.addPage([W, H]);
  let y = H - margin;
  const line = (text: string, size = 11, f: PDFFont = font, indent = 0) => {
    for (const l of wrap(f, drawable(f, text), size, W - 2 * margin - indent)) {
      if (y < margin + size) {
        page = doc.addPage([W, H]);
        y = H - margin;
      }
      page.drawText(l, { x: margin + indent, y: y - size, size, font: f, color: rgb(0.1, 0.1, 0.15) });
      y -= size * 1.35;
    }
  };
  line(`Comments on ${info.title}`, 16, bold);
  const who = [info.studentName, info.version > 1 ? `version ${info.version}` : null].filter(Boolean).join(" · ");
  if (who) line(who, 11);
  y -= 8;
  if (info.score) {
    line(info.score.total === null ? "No score: this one is for feedback" : `Score: ${num(info.score.total)} / ${num(info.score.points)}`, 13, bold);
    if (info.score.gave !== null) line(`The rubric gave ${num(info.score.gave)}. The teacher changed the final score.`, 11);
    for (const r of info.score.rubric) {
      line(r.score ? `${r.title}: ${r.score}` : r.title, 11, font, 12);
      if (r.comment) line(r.comment, 11, font, 24);
    }
    y -= 6;
  }
  if (info.note.trim()) {
    line("Note from your teacher", 12, bold);
    line(info.note, 11);
    y -= 6;
  }
  line(comments.length ? `Comments (${comments.length})` : "No comments", 12, bold);
  for (const c of comments) {
    line(`${c.number}. (page ${c.page}) ${c.body.trim() || "(no words)"}`, 11, font, 12);
  }
  return doc.save();
}

function drawMark(page: PDFPage, m: Mark, font: PDFFont, bold: PDFFont) {
  const size = page.getSize();
  const geo = { width: size.width, height: size.height, rotation: page.getRotation().angle };
  const at = (f: Pt) => toPdf(geo, f);
  const color = COLORS[m.color] ?? COLORS.red;
  // Sizes in points, relative to the page as shown.
  const shownWidth = geo.rotation % 180 === 0 ? geo.width : geo.height;
  const unit = shownWidth / 612;

  if ("w" in m.shape) {
    const a = at({ x: m.shape.x, y: m.shape.y });
    const b = at({ x: m.shape.x + m.shape.w, y: m.shape.y + m.shape.h });
    const rect = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
    if (m.kind === "highlight") page.drawRectangle({ ...rect, color, opacity: 0.25, borderWidth: 0 });
    else page.drawRectangle({ ...rect, borderColor: color, borderWidth: 2 * unit, opacity: 0 });
    return;
  }
  if ("points" in m.shape) {
    const pts = m.shape.points.map(([x, y]) => at({ x, y }));
    for (let i = 1; i < pts.length; i++) {
      page.drawLine({ start: pts[i - 1], end: pts[i], thickness: 2 * unit, color, lineCap: 1 });
    }
    return;
  }
  const c = { x: m.shape.x, y: m.shape.y };
  const p = at(c);
  // Stamps, drawn as lines (the standard fonts have no ✓ or ✕), in the page's shown directions.
  const step = 9 / shownWidth; // as a fraction of the shown width
  const off = (dx: number, dy: number) => at({ x: c.x + dx * step, y: c.y + dy * step * (geo.rotation % 180 === 0 ? geo.width / geo.height : geo.height / geo.width) });
  if (m.kind === "check") {
    page.drawLine({ start: off(-1, 0), end: off(-0.3, 0.8), thickness: 3 * unit, color, lineCap: 1 });
    page.drawLine({ start: off(-0.3, 0.8), end: off(1.1, -1), thickness: 3 * unit, color, lineCap: 1 });
    return;
  }
  if (m.kind === "cross") {
    page.drawLine({ start: off(-0.9, -0.9), end: off(0.9, 0.9), thickness: 3 * unit, color, lineCap: 1 });
    page.drawLine({ start: off(-0.9, 0.9), end: off(0.9, -0.9), thickness: 3 * unit, color, lineCap: 1 });
    return;
  }
  const turn = degrees(geo.rotation);
  if (m.kind === "comment") {
    const r = 8 * unit;
    page.drawCircle({ x: p.x, y: p.y, size: r, color });
    const label = String(m.number ?? "");
    const ts = 9 * unit;
    const tw = bold.widthOfTextAtSize(label, ts);
    // Centered on the pin, upright as shown.
    const o = at({ x: c.x - tw / 2 / shownWidth, y: c.y + (ts * 0.35) / shownWidth * (geo.rotation % 180 === 0 ? geo.width / geo.height : geo.height / geo.width) });
    page.drawText(label, { x: o.x, y: o.y, size: ts, font: bold, color: rgb(1, 1, 1), rotate: turn });
    return;
  }
  if (m.kind === "text") {
    const ts = 10 * unit;
    const text = drawable(font, m.body || "");
    const lines = wrap(font, text, ts, shownWidth * 0.4);
    lines.forEach((l, i) => {
      const o = at({ x: c.x, y: c.y + ((i + 0.35) * ts * 1.25) / shownWidth * (geo.rotation % 180 === 0 ? geo.width / geo.height : geo.height / geo.width) });
      page.drawText(l, { x: o.x, y: o.y, size: ts, font: bold, color, rotate: turn });
    });
  }
}
