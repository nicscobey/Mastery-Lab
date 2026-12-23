// The tables on a Canvas front page (U6, docs/units-page-design.md §5).
// Some teachers never used modules: their course home page is a table, one
// row per day or week (date | topic | homework, in any order). This reads
// those tables into rows the plan can turn into units, dated headings, text
// and the items each row links to. Pure: no database, no STEMwise rules.
//
// Read for any teacher's course: columns in any order, header rows or none,
// week-level rows, merged cells (colspan and rowspan), several tables on one
// page, and bold or full-width rows that name a unit.

import { isStudioHost } from "./studio";
import { decodeEntities } from "./html-text";

/** A day as a table writes it: the year only when the table says it. */
export type MonthDay = { y: number | null; m: number; d: number };
export type DateRange = { start: MonthDay; end: MonthDay | null };

export type RowLink =
  /** A Canvas page (by its address name), assignment or quiz (by id): an item the import may bring. */
  | { kind: "page" | "assignment" | "quiz"; ref: string; text: string }
  /** Another website: becomes a Link item. */
  | { kind: "web"; url: string; text: string }
  /** A file in the export: stays on the page. */
  | { kind: "file"; text: string }
  /** Anything in Canvas itself (modules, grades, discussions): never kept as a link. */
  | { kind: "canvas"; text: string };

export type TableRow = {
  /** Which table on the page (0 first). */
  table: number;
  /** The date words, as written ("Mon 1/5", "Jan 5–9"). */
  dateText: string | null;
  dates: DateRange | null;
  /** What the heading says: the topic, else the date words. Empty: nothing to say. */
  title: string;
  /** The row's other words, each with its column's name when the table has one. */
  lines: { label: string | null; text: string }[];
  links: RowLink[];
  /** A bold or full-width row: the name of a unit, not a day. */
  boundary: string | null;
  /** False: something is in the row (a picture, say) but no words to read. */
  understood: boolean;
};

export type FrontTable = {
  /** A heading just before the table ("Semester 1"), if there is one. */
  before: string | null;
  columns: (string | null)[];
  rows: TableRow[];
};

export type FrontTables = {
  tables: FrontTable[];
  /** Words on the page outside its tables and their headings. */
  otherWords: number;
};

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const ORD = "(?:st|nd|rd|th)?";
const YEAR = "(?:,?\\s*(\\d{4}))?";
/** One day, in the forms teachers type. Groups: iso y m d | numeric m d y | month-name m d y | day-month d m y. */
const DAY = new RegExp(
  `(?:(\\d{4})-(\\d{1,2})-(\\d{1,2})` +
    `|\\b(\\d{1,2})\\/(\\d{1,2})(?:\\/(\\d{2,4}))?(?![\\d/])` +
    `|\\b${MONTH}\\s+(\\d{1,2})${ORD}\\b${YEAR}` +
    `|\\b(\\d{1,2})${ORD}\\s+${MONTH}\\b${YEAR})`,
  "i",
);
const DASH = /^\s*(?:-|–|—|to|through|thru|until)\s*/i;

const fullYear = (s: string | undefined) => {
  if (!s) return null;
  const n = Number(s);
  return s.length === 2 ? 2000 + n : n;
};

function dayOf(m: RegExpExecArray): MonthDay | null {
  let out: MonthDay | null = null;
  if (m[1]) out = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  else if (m[4]) out = { y: fullYear(m[6]), m: Number(m[4]), d: Number(m[5]) };
  else if (m[7]) out = { y: fullYear(m[9]), m: MONTHS[m[7].toLowerCase().replace(/\.$/, "")] ?? 0, d: Number(m[8]) };
  else if (m[10]) out = { y: fullYear(m[12]), m: MONTHS[m[11].toLowerCase().replace(/\.$/, "")] ?? 0, d: Number(m[10]) };
  if (!out || out.m < 1 || out.m > 12 || out.d < 1 || out.d > 31) return null;
  return out;
}

/**
 * The first day (or range of days) in some words: "1/5", "Mon Jan 5",
 * "Jan 5–9", "1/5 - 1/9", "Week of Jan 5" (Monday to Friday), "2026-01-05".
 */
export function readDates(text: string): (DateRange & { at: number; length: number }) | null {
  const m = DAY.exec(text);
  if (!m) return null;
  const start = dayOf(m);
  if (!start) return null;
  let length = m[0].length;
  let end: MonthDay | null = null;
  const rest = text.slice(m.index + length);
  const dash = DASH.exec(rest);
  if (dash) {
    const after = rest.slice(dash[0].length);
    const second = new RegExp(`^(?:${DAY.source})`, "i").exec(after);
    const bare = /^(\d{1,2})(?:st|nd|rd|th)?\b(?![/:])/.exec(after);
    if (second && dayOf(second)) {
      end = dayOf(second);
      length += dash[0].length + second[0].length;
    } else if (bare && Number(bare[1]) >= 1 && Number(bare[1]) <= 31) {
      // "Jan 5-9", "1/5-9": the same month.
      end = { y: start.y, m: start.m, d: Number(bare[1]) };
      length += dash[0].length + bare[0].length;
    }
  } else if (/week\s+of\s*$/i.test(text.slice(0, m.index))) {
    end = { ...start, d: start.d + 4 };
  }
  return { start, end, at: m.index, length };
}

/** The school year a day falls in, by the year it starts (August to July). */
export const schoolYearOf = (date: Date) => (date.getUTCMonth() >= 7 ? date.getUTCFullYear() : date.getUTCFullYear() - 1);

/** A day as an ISO date, in the school year that starts in `schoolYear` unless it says its year. Null if there's no such day. */
export function onDay(day: MonthDay, schoolYear: number): string | null {
  const y = day.y ?? (day.m >= 8 ? schoolYear : schoolYear + 1);
  const t = new Date(Date.UTC(y, day.m - 1, day.d));
  // "Jan 5-9" style ranges past the month's end roll on into the next month.
  if (t.getUTCFullYear() < 1900 || t.getUTCFullYear() > 2200) return null;
  if (day.d <= 28 && (t.getUTCMonth() !== day.m - 1 || t.getUTCDate() !== day.d)) return null;
  return t.toISOString().slice(0, 10);
}

/** Days to move dates by, whole weeks so Monday stays Monday, from one school year to another. */
export function weeksBetween(fromYear: number, toYear: number): number {
  const days = (Date.UTC(toYear, 7, 1) - Date.UTC(fromYear, 7, 1)) / 86_400_000;
  return Math.round(days / 7) * 7;
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

type RawCell = { html: string; th: boolean; colspan: number; rowspan: number };

/** Words, with line breaks where the page had them. */
function wordsOf(html: string): string[] {
  return decodeEntities(
    html
      .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "")
      .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const attr = (attrs: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(attrs);
const attrValue = (attrs: string, name: string) => {
  const m = attr(attrs, name);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : null;
};
const span = (attrs: string, name: string) => Math.max(1, Math.min(50, Math.floor(Number(attrValue(attrs, name) ?? "1")) || 1));

/** The outermost tables of a page, as rows of cells; a table inside a cell stays in that cell. */
function rawTables(html: string): { start: number; end: number; rows: RawCell[][] }[] {
  const out: { start: number; end: number; rows: RawCell[][] }[] = [];
  const tag = /<(\/?)(table|tr|td|th)\b([^>]*)>/gi;
  let depth = 0;
  let current: { start: number; end: number; rows: RawCell[][] } | null = null;
  let cell: { from: number; th: boolean; attrs: string } | null = null;
  const closeCell = (at: number) => {
    if (cell && current) {
      const row = current.rows[current.rows.length - 1];
      row?.push({ html: html.slice(cell.from, at), th: cell.th, colspan: span(cell.attrs, "colspan"), rowspan: span(cell.attrs, "rowspan") });
    }
    cell = null;
  };
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    const [whole, close, nameRaw, attrs] = m;
    const name = nameRaw.toLowerCase();
    if (name === "table") {
      if (!close) {
        depth += 1;
        if (depth === 1) current = { start: m.index, end: m.index, rows: [] };
      } else if (depth > 0) {
        depth -= 1;
        if (depth === 0 && current) {
          closeCell(m.index);
          current.end = m.index + whole.length;
          out.push(current);
          current = null;
        }
      }
      continue;
    }
    if (depth !== 1 || !current) continue;
    if (name === "tr") {
      closeCell(m.index);
      if (!close) current.rows.push([]);
    } else if (!close) {
      closeCell(m.index);
      if (current.rows.length === 0) current.rows.push([]);
      cell = { from: m.index + whole.length, th: name === "th", attrs };
    } else {
      closeCell(m.index);
    }
  }
  return out;
}

const isCanvasHost = (host: string, canvasHost: string | null) =>
  /(^|\.)instructure\.com$/i.test(host) || /(^|\.)canvaslms\.com$/i.test(host) || isStudioHost(host) || (canvasHost !== null && host === canvasHost);

/** A link, by where it goes. Canvas's own addresses are never kept. */
export function readLink(href: string, text: string, canvasHost: string | null): RowLink | null {
  const h = decodeEntities(href).trim();
  if (!h || h.startsWith("#") || /^(mailto|tel|javascript):/i.test(h)) return null;
  let ref: string;
  const wiki = /^\$WIKI_REFERENCE\$\/pages\/([^?#]+)/.exec(h) ?? /^\$CANVAS_COURSE_REFERENCE\$\/pages\/([^?#]+)/.exec(h);
  const object = /^\$CANVAS_OBJECT_REFERENCE\$\/(assignments|quizzes)\/([^?#/]+)/.exec(h);
  if (wiki || object) {
    ref = wiki ? wiki[1] : object![2];
    try {
      ref = decodeURIComponent(ref);
    } catch {
      // As written.
    }
    return { kind: wiki ? "page" : object![1] === "assignments" ? "assignment" : "quiz", ref, text };
  }
  if (h.startsWith("$IMS-CC-FILEBASE$")) return { kind: "file", text };
  if (h.startsWith("$") || h.startsWith("/") || !/^https?:\/\//i.test(h)) return { kind: "canvas", text };
  let host: string;
  try {
    host = new URL(h).hostname.toLowerCase();
  } catch {
    return { kind: "canvas", text };
  }
  if (isCanvasHost(host, canvasHost) || /\/courses\/\d+/.test(h)) return { kind: "canvas", text };
  return { kind: "web", url: h, text };
}

/** Sites students often can't open from outside Canvas without the right sharing. */
export function needsSharing(url: string): boolean {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return /(^|\.)(docs|drive|sites|classroom|jamboard)\.google\.com$|(^|\.)forms\.gle$|(^|\.)onedrive\.live\.com$|(^|\.)1drv\.ms$|(^|\.)sharepoint\.com$|(^|\.)dropbox\.com$|(^|\.)box\.com$|(^|\.)office\.com$/.test(host);
}

const TITLE_COLUMN = /topic|lesson|title|in class|class ?work|agenda|focus|what we|activit|learning|plan|content|objective|target|theme|subject/i;
const LABEL = /^(week|wk|day|unit|lesson|class|module|session|block|period)\s*#?\d+[a-z]?$/i;
const isBold = (html: string) => {
  const words = wordsOf(html).join(" ");
  if (!words) return false;
  const bold = [...html.matchAll(/<(strong|b|h[1-6])\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)].map((m) => wordsOf(m[2]).join(" ")).join(" ");
  return bold.replace(/\s+/g, "") === words.replace(/\s+/g, "");
};
const hasPicture = (html: string) => /<(img|iframe|video|audio|object|embed)\b/i.test(html);

/** Every table on a page that has rows, read into dated rows. */
export function readFrontTables(html: string, canvasHost: string | null = null): FrontTables {
  const raw = rawTables(html);
  const tables: FrontTable[] = [];
  let other = html;
  for (const [index, t] of raw.entries()) {
    // The heading just before it, after the table before.
    const gap = html.slice(index === 0 ? 0 : raw[index - 1].end, t.start);
    const heads = [...gap.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)];
    const before = heads.length ? wordsOf(heads[heads.length - 1][2]).join(" ").slice(0, 120) || null : null;
    if (heads.length) other = other.replace(heads[heads.length - 1][0], " ");
    other = other.replace(html.slice(t.start, t.end), " ");

    // The grid: each cell in every slot it covers; a slot under a rowspan is "carried".
    type Slot = { cell: RawCell; first: boolean; carried: boolean };
    const grid: Slot[][] = [];
    for (const [r, cells] of t.rows.entries()) {
      grid[r] ??= [];
      let c = 0;
      for (const cell of cells) {
        while (grid[r][c]) c += 1;
        for (let dr = 0; dr < cell.rowspan && r + dr < t.rows.length; dr += 1) {
          grid[r + dr] ??= [];
          for (let dc = 0; dc < cell.colspan; dc += 1) grid[r + dr][c + dc] = { cell, first: dc === 0, carried: dr > 0 };
        }
        c += cell.colspan;
      }
    }
    const width = Math.max(0, ...grid.map((r) => r.length));
    if (width === 0) continue;

    // A header row: the first, if it's all header cells (or all bold, with no links or dates).
    const firstCells = t.rows[0] ?? [];
    const header =
      firstCells.length > 0 &&
      (firstCells.every((c) => c.th) ||
        (firstCells.length > 1 && firstCells.every((c) => !wordsOf(c.html).length || isBold(c.html)) && !firstCells.some((c) => /<a\b/i.test(c.html) || readDates(wordsOf(c.html).join(" ")))));
    const columns: (string | null)[] = Array.from({ length: width }, (_, c) => {
      const slot = header ? grid[0]?.[c] : undefined;
      return slot?.first ? wordsOf(slot.cell.html).join(" ").slice(0, 60) || null : null;
    });
    const body = grid.slice(header ? 1 : 0);

    const fullWidth = (row: Slot[]) => {
      const own = new Set(row.filter((s) => s && !s.carried).map((s) => s.cell));
      return width > 1 && own.size === 1 && [...own][0].colspan >= width;
    };

    // The date column: most of its filled cells read as dates.
    let dateColumn = -1;
    let best = 0;
    for (let c = 0; c < width; c += 1) {
      let filled = 0;
      let dated = 0;
      for (const row of body) {
        const s = row[c];
        if (!s || !s.first || s.carried || fullWidth(row)) continue;
        const words = wordsOf(s.cell.html).join(" ");
        if (!words) continue;
        filled += 1;
        if (readDates(words)) dated += 1;
      }
      if (filled > 0 && dated / filled >= 0.6 && dated > best) {
        best = dated;
        dateColumn = c;
      }
    }
    // A link that becomes an item (a course item, or a Link) shows as that item, so its words leave the row's text.
    const ownWords = (cellHtml: string) =>
      wordsOf(
        cellHtml.replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (whole, attrs: string, inner: string) => {
          const link = readLink(attrValue(attrs, "href") ?? "", "", canvasHost);
          return link && link.kind !== "file" && link.kind !== "canvas" ? " " : inner;
        }),
      );
    const cellsOf = (row: Slot[]) => row.flatMap((s, c) => (s && s.first && !s.carried ? [{ c, cell: s.cell }] : []));
    const filledIn = (c: number) => body.filter((row) => !fullWidth(row) && cellsOf(row).some((x) => x.c === c && ownWords(x.cell.html).length > 0)).length;
    // The heading's words: a column named like a topic, else the one with words in most rows.
    let titleColumn = columns.findIndex((name, c) => c !== dateColumn && name !== null && TITLE_COLUMN.test(name));
    // A column of labels ("Week 1", "Day 3") goes in front of the heading.
    const labelColumn = Array.from({ length: width }, (_, c) => c).find((c) => {
      if (c === dateColumn || c === titleColumn) return false;
      const cells = body.flatMap((row) => (fullWidth(row) ? [] : cellsOf(row).filter((x) => x.c === c).map((x) => ownWords(x.cell.html).join(" "))));
      const said = cells.filter(Boolean);
      return said.length > 0 && said.filter((w) => LABEL.test(w)).length / said.length >= 0.6;
    }) ?? -1;
    if (titleColumn < 0) {
      let most = 0;
      for (let c = 0; c < width; c += 1) {
        if (c === dateColumn || c === labelColumn) continue;
        const n = filledIn(c);
        if (n > most) {
          most = n;
          titleColumn = c;
        }
      }
    }

    const rows: TableRow[] = [];
    for (const row of body) {
      const own = cellsOf(row);
      const links: RowLink[] = [];
      for (const { cell } of own) {
        for (const a of cell.html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
          const link = readLink(attrValue(a[1], "href") ?? "", wordsOf(a[2]).join(" ").slice(0, 200), canvasHost);
          if (link) links.push(link);
        }
      }
      const anything = own.some(({ cell }) => wordsOf(cell.html).length > 0 || hasPicture(cell.html) || /<a\b/i.test(cell.html));
      if (!anything) continue;
      const wide = fullWidth(row);

      // The date: its own column (a merged date cell counts for every row it covers).
      const dateSlot = dateColumn >= 0 && !wide ? row[dateColumn] : undefined;
      const dateWords = dateSlot ? wordsOf(dateSlot.cell.html).join(" ") : "";
      const read = dateWords ? readDates(dateWords) : null;
      const dateText = read ? dateWords.slice(0, 80) : null;

      const words = own.map(({ c, cell }) => ({ c, lines: ownWords(cell.html) })).filter((w) => (wide || w.c !== dateColumn) && w.lines.length > 0);
      const allBold = own.filter(({ c }) => wide || c !== dateColumn).every(({ cell }) => !wordsOf(cell.html).length || isBold(cell.html));
      const boundaryText = own
        .filter(({ c }) => wide || c !== dateColumn)
        .map(({ cell }) => wordsOf(cell.html).join(" "))
        .filter(Boolean)
        .join(" ")
        .slice(0, 120);
      const boundary = !read && boundaryText && (wide || (allBold && width > 1)) ? boundaryText : null;

      const label = words.find((w) => w.c === labelColumn);
      const main = words.find((w) => w.c === titleColumn) ?? words.find((w) => w !== label);
      const head = [label?.lines.join(" "), main?.lines[0]].filter(Boolean).join(" · ").replace(/\s*[:\-–—]\s*$/, "");
      const title = (head || dateText || links.find((l) => l.text)?.text || "").slice(0, 200);
      const lines: TableRow["lines"] = [];
      for (const w of words) {
        if (w === label) continue;
        const rest = w === main ? w.lines.slice(1) : w.lines;
        if (rest.length) lines.push({ label: columns[w.c] ?? null, text: rest.join(" · ").slice(0, 2000) });
      }
      rows.push({
        table: tables.length,
        dateText,
        dates: read ? { start: read.start, end: read.end } : null,
        title: boundary ? "" : title,
        lines: boundary ? [] : lines,
        links,
        boundary,
        understood: Boolean(boundary || title),
      });
    }
    if (rows.length) tables.push({ before, columns, rows });
  }
  const otherWords = wordsOf(other).join(" ").split(" ").filter(Boolean).length;
  return { tables, otherWords };
}
