// The full editor's sanitizer (docs/resources-design.md §1, §1a): one
// allowlist per level. Like lib/rich-text.ts it's our own code with no DOM,
// so it runs the same on the server (saving) and in the browser (the editor),
// and stored text is sanitized again whenever it's shown.
//
// Levels (§1a):
//   short    bold, italic, underline, sub/superscript, math, links, line
//            breaks, bulleted lists (answer choices, descriptions, reasons)
//   question everything except columns, collapsible sections, file cards
//            and embeds that leave the page (question text, explanations,
//            feedback); videos and activities (PhET, Desmos…) stay
//   full     everything (resources, the syllabus, instructions)
//
// How it works: the input is read into a small tree (forgiving, like a
// browser: unclosed tags close, stray closing tags are ignored, script and
// the like are dropped with their contents), then written out again from
// scratch with only what the level allows. Every attribute is rebuilt from a
// checked value; classes come from fixed lists; there are no inline styles.
// What a level doesn't allow keeps its text (a heading becomes a paragraph,
// a table's cells become paragraphs, a box's insides stay).
//
// Saved text written by today's editor (lib/rich-text.ts, "basic") comes out
// of every level that allows its tags unchanged (lib/test/rich-text-levels.test.ts).

import { cleanTitle, embedPageUrl, PROVIDER_LABELS, QUESTION_EMBEDS, validAspect, validEmbed, type Embed } from "@/lib/embeds";
import { isNoteDrawing, NOTE_DRAWINGS } from "@/lib/note-drawings";
import { safeImageUrl, safeLinkUrl } from "@/lib/rich-text";

export type RichLevel = "short" | "question" | "full";

export const RICH_LEVEL_MAX_LENGTH: Record<RichLevel, number> = { short: 5_000, question: 50_000, full: 500_000 };
const INPUT_MAX_LENGTH = 2_000_000;

/** The fixed palettes (each passes contrast in light and dark; drawn by class, never by style). */
export const TEXT_COLORS = ["red", "orange", "green", "blue", "purple", "gray"] as const;
export const HIGHLIGHTS = ["yellow", "green", "blue", "pink"] as const;
export const BOX_KINDS = ["note", "tip", "warning", "safety"] as const;
export const ALIGNS = ["center", "right", "justify"] as const;
/** STEMwise items a link can point at (followed by id, so renames and moves don't break it). */
export const ITEM_KINDS = ["unit", "practice", "assessment", "lab", "video", "resource", "handin"] as const;

type Level = RichLevel;
const allows = {
  headings: (l: Level) => l !== "short",
  orderedLists: (l: Level) => l !== "short",
  checklists: (l: Level) => l !== "short",
  colors: (l: Level) => l !== "short",
  strike: (l: Level) => l !== "short",
  align: (l: Level) => l !== "short",
  quote: (l: Level) => l !== "short",
  divider: (l: Level) => l !== "short",
  boxes: (l: Level) => l !== "short",
  tables: (l: Level) => l !== "short",
  pictures: (l: Level) => l !== "short",
  /** A blank in a Fill in the blanks question (K3): question text only. */
  blanks: (l: Level) => l === "question",
  blockMath: (l: Level) => l !== "short",
  collapsible: (l: Level) => l === "full",
  columns: (l: Level) => l === "full",
  /** Files stored in STEMwise (R2): pictures and attachment cards. Question text uses question pictures instead. */
  files: (l: Level) => l === "full",
  /** Words to fill in on notes' handout (docs/made-notes-design.md). */
  fills: (l: Level) => l === "full",
  /** Drawings with words around them, on notes' slides. */
  drawings: (l: Level) => l === "full",
  embed: (l: Level, e: Pick<Embed, "provider">) => l === "full" || (l === "question" && QUESTION_EMBEDS.includes(e.provider)),
};

// ---------------------------------------------------------------------------
// Reading: tags and text into a tree

type El = { tag: string; attrs: Map<string, string>; kids: Node[] };
type Node = El | string;

const VOID = new Set(["br", "hr", "img", "input", "meta", "link", "col", "wbr", "source", "area", "base"]);
const DROP_WITH_CONTENT = new Set(["script", "style", "template", "noscript", "iframe", "object", "embed", "svg", "math", "textarea", "select", "head", "title", "xml", "button", "canvas", "video", "audio"]);
/** Opening one of these closes an open <p> (as a browser does). */
const CLOSES_P = new Set(["p", "div", "ul", "ol", "table", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "details", "section", "article", "header", "footer", "figure", "pre", "address", "aside", "main", "nav"]);

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]{2,8});?/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "�";
      return String.fromCodePoint(code);
    }
    return NAMED[body.toLowerCase()] ?? whole;
  });
}
const escapeText = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (t: string) => escapeText(t).replace(/"/g, "&quot;");

function readAttributes(source: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const re = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    const name = m[1].toLowerCase();
    if (!attrs.has(name)) attrs.set(name, decodeEntities(m[2] ?? m[3] ?? m[4] ?? ""));
  }
  return attrs;
}

function parse(html: string): El {
  const root: El = { tag: "#root", attrs: new Map(), kids: [] };
  const stack: El[] = [root];
  const top = () => stack[stack.length - 1];
  // A closing tag never reaches out of a cell or an item, except the tags that close those.
  const crosses: Record<string, string[]> = { td: ["tr", "table", "tbody", "thead", "tfoot"], th: ["tr", "table", "tbody", "thead", "tfoot"], li: ["ul", "ol"] };
  const closeTo = (tag: string) => {
    for (let i = stack.length - 1; i > 0; i -= 1) {
      if (stack[i].tag === tag) {
        stack.length = i;
        return;
      }
      const may = crosses[stack[i].tag];
      if (may && !may.includes(tag)) return;
    }
  };
  const nearest = (tags: string[]) => stack.findLastIndex((e) => tags.includes(e.tag));
  const tagRe = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<[!?][^>]*>?|<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let last = 0;
  let dropping: string | null = null;
  for (let m = tagRe.exec(html); m; m = tagRe.exec(html)) {
    if (m.index > last && !dropping) top().kids.push(decodeEntities(html.slice(last, m.index)));
    last = tagRe.lastIndex;
    const name = m[1]?.toLowerCase();
    if (!name) continue;
    const closing = m[0][1] === "/";
    if (dropping) {
      if (closing && name === dropping) dropping = null;
      continue;
    }
    if (DROP_WITH_CONTENT.has(name)) {
      if (!closing && !/\/\s*$/.test(m[2] ?? "")) dropping = name;
      continue;
    }
    if (closing) {
      if (!VOID.has(name)) closeTo(name);
      continue;
    }
    if (CLOSES_P.has(name) && stack.some((e) => e.tag === "p")) closeTo("p");
    // A new item, row or cell closes the one before it.
    if (name === "li") {
      const at = stack.findLastIndex((e) => e.tag === "li" || e.tag === "ul" || e.tag === "ol");
      if (at > 0 && stack[at].tag === "li") stack.length = at;
    }
    if (name === "td" || name === "th") {
      const at = nearest(["td", "th", "tr", "table"]);
      if (at > 0 && (stack[at].tag === "td" || stack[at].tag === "th")) stack.length = at;
    }
    if (name === "tr") {
      const at = nearest(["tr", "table"]);
      if (at > 0 && stack[at].tag === "tr") stack.length = at;
    }
    const el: El = { tag: name, attrs: readAttributes(m[2] ?? ""), kids: [] };
    top().kids.push(el);
    if (!VOID.has(name) && !/\/\s*$/.test(m[2] ?? "")) {
      if (stack.length > 200) continue; // too deep: its contents go to the parent
      stack.push(el);
    }
  }
  if (last < html.length && !dropping) top().kids.push(decodeEntities(html.slice(last)));
  return root;
}

// ---------------------------------------------------------------------------
// Writing: only what the level allows

/** Blocks: tags that sit on their own lines. Anything else is inline. */
const BLOCKISH = new Set([
  "p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "table", "thead", "tbody", "tfoot", "tr", "td", "th",
  "blockquote", "hr", "details", "summary", "section", "article", "header", "footer", "figure", "figcaption", "pre",
  "address", "aside", "main", "nav", "center", "dl", "dt", "dd", "caption",
]);
const isBlock = (n: Node) => typeof n !== "string" && (BLOCKISH.has(n.tag) || isBlockMath(n) || isEmbed(n));
const classes = (el: El) => new Set((el.attrs.get("class") ?? "").split(/\s+/).filter(Boolean));
const style = (el: El) => (el.attrs.get("style") ?? "").toLowerCase().replace(/\s+/g, "");
const isBlockMath = (el: El) => el.attrs.has("data-math-block");
const isEmbed = (el: El) => el.attrs.has("data-embed");
/** A question picture: the id of its question_pictures row, never a URL (design §1a, "one format"). */
const isQuestionPicture = (el: El) => el.attrs.has("data-picture");
const PICTURE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A stored file (R2), by its content_files id: a picture, or an attachment card. Never a link. */
const isFilePicture = (el: El) => el.attrs.has("data-file-picture");
const isFileCard = (el: El) => el.attrs.has("data-file");
export const FILE_PICTURE_SIZES = ["small", "medium", "full"] as const;
/** Blocks that are their attributes, not their text: flattening one to its words would lose it. */
const isWhole = (el: El) => isBlockMath(el) || isEmbed(el) || isFilePicture(el) || isFileCard(el) || isQuestionPicture(el);
const holdsWhole = (n: Node): boolean => typeof n !== "string" && (isWhole(n) || n.kids.some(holdsWhole));
const oneLine = (t: string | undefined, max: number) => (t ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const whole = (t: string | undefined, max: number) => (/^[0-9]{1,10}$/.test(t ?? "") && Number(t) >= 1 && Number(t) <= max ? String(Number(t)) : null);

/** LaTeX as stored in a math node: no control characters, a sane length. */
function cleanLatex(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  const t = raw.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim();
  return t && t.length <= 2000 ? t : null;
}

type Marks = Set<string>;

/** The most blanks a question has (K3). */
export const MAX_BLANKS = 20;
/** The longest line for a word to fill in, in letters. */
const FILL_WIDEST = 40;

class Writer {
  private level: Level;
  /** Blanks are numbered in the order they come, 1 to MAX_BLANKS. */
  private blanks = 0;
  /** Write the words to fill in as empty lines of about their length: the handout before the answer key. */
  private emptied: boolean;
  constructor(level: Level, emptied = false) {
    this.level = level;
    this.emptied = emptied;
  }

  /** Block content: loose inline pieces are gathered into paragraphs. */
  blocks(kids: Node[], depth = 0): string {
    const out: string[] = [];
    let run: Node[] = [];
    const flush = () => {
      if (run.length) {
        const inner = this.inline(run, new Set());
        if (inner) out.push(`<p>${inner}</p>`);
      }
      run = [];
    };
    for (const k of kids) {
      if (isBlock(k)) {
        flush();
        out.push(this.block(k as El, depth));
      } else if (typeof k !== "string" && k.kids.some(isBlock) && depth < 40) {
        // Inline formatting around blocks (Google Docs' outer <b>): a wrapper.
        flush();
        out.push(this.blocks(k.kids, depth + 1));
      } else run.push(k);
    }
    flush();
    return out.join("");
  }

  private alignClass(el: El): string {
    if (!allows.align(this.level)) return "";
    const c = classes(el);
    const fromClass = ALIGNS.find((a) => c.has(`ta-${a}`));
    const fromStyle = ALIGNS.find((a) => style(el).includes(`text-align:${a}`));
    const a = fromClass ?? fromStyle;
    return a ? ` class="ta-${a}"` : "";
  }

  private paragraph(el: El, tag: string, depth: number): string {
    // A "paragraph" that holds blocks (a <div> around paragraphs, Google
    // Docs' outer <b>) is just a wrapper: its blocks come through.
    if (el.kids.some(isBlock)) return this.blocks(el.kids, depth + 1);
    const inner = this.inline(el.kids, new Set());
    return inner ? `<${tag}${this.alignClass(el)}>${inner}</${tag}>` : "";
  }

  block(el: El, depth: number): string {
    if (depth > 40) {
      // Too deep to keep its shape: its words, in one paragraph.
      const words = this.inline(el.kids, new Set());
      return words.trim() ? `<p>${words}</p>` : "";
    }
    const L = this.level;
    const c = classes(el);
    if (isBlockMath(el)) {
      const tex = cleanLatex(el.attrs.get("data-math-block"));
      if (!tex) return "";
      return allows.blockMath(L) ? `<div data-math-block="${escapeAttr(tex)}"></div>` : `<p><span data-math="${escapeAttr(tex)}"></span></p>`;
    }
    if (isEmbed(el)) return this.embed(el);
    if (isFilePicture(el)) {
      const id = (el.attrs.get("data-file-picture") ?? "").toLowerCase();
      if (!PICTURE_ID.test(id)) return "";
      const caption = oneLine(el.attrs.get("data-caption"), 300);
      if (!allows.files(L)) return caption ? `<p>${escapeText(caption)}</p>` : "";
      const size = FILE_PICTURE_SIZES.find((x) => x === el.attrs.get("data-size")) ?? "full";
      const w = whole(el.attrs.get("data-width"), 10000);
      const h = whole(el.attrs.get("data-height"), 10000);
      return `<div data-file-picture="${id}" data-alt="${escapeAttr(oneLine(el.attrs.get("data-alt"), 300))}" data-caption="${escapeAttr(caption)}" data-size="${size}"${
        w && h ? ` data-width="${w}" data-height="${h}"` : ""
      }></div>`;
    }
    if (isFileCard(el)) {
      const id = (el.attrs.get("data-file") ?? "").toLowerCase();
      if (!PICTURE_ID.test(id)) return "";
      const name = oneLine(el.attrs.get("data-name"), 200) || "File";
      if (!allows.files(L)) return `<p>${escapeText(name)}</p>`;
      const bytes = whole(el.attrs.get("data-bytes"), 104857600) ?? "1";
      const mime = /^[a-z0-9.+-]{1,60}\/[a-z0-9.+-]{1,60}$/.test(el.attrs.get("data-mime") ?? "") ? el.attrs.get("data-mime")! : "application/octet-stream";
      return `<div data-file="${id}" data-name="${escapeAttr(name)}" data-bytes="${bytes}" data-mime="${mime}"></div>`;
    }
    if (isQuestionPicture(el)) {
      const id = (el.attrs.get("data-picture") ?? "").toLowerCase();
      return PICTURE_ID.test(id) ? `<div data-picture="${id}"></div>` : "";
    }
    switch (el.tag) {
      case "h1":
      case "h2":
      case "h3":
      case "h4":
      case "h5":
      case "h6": {
        const n = Math.min(4, Math.max(2, Number(el.tag[1])));
        return this.paragraph(el, allows.headings(L) ? `h${n}` : "p", depth);
      }
      case "ul":
      case "ol":
        return this.list(el, depth);
      case "li":
        // An item with no list: a paragraph.
        return this.paragraph(el, "p", depth);
      case "hr":
        return allows.divider(L) ? "<hr>" : "";
      case "blockquote": {
        const inner = this.blocks(el.kids, depth + 1);
        return inner && allows.quote(L) ? `<blockquote>${inner}</blockquote>` : inner;
      }
      case "details": {
        const summary = el.kids.find((k): k is El => typeof k !== "string" && k.tag === "summary");
        const rest = el.kids.filter((k) => k !== summary);
        const head = summary ? this.inline(summary.kids, new Set()) : "";
        const body = this.blocks(rest, depth + 1);
        if (!allows.collapsible(L)) return (head ? `<p>${head}</p>` : "") + body;
        if (!head && !body) return "";
        return `<details><summary>${head || "Show more"}</summary>${body}</details>`;
      }
      case "summary":
        return this.paragraph(el, "p", depth);
      case "table":
      case "thead":
      case "tbody":
      case "tfoot":
        return this.table(el, depth);
      case "tr":
      case "td":
      case "th":
        // Rows and cells outside a table: their contents as paragraphs.
        return this.blocks(el.kids, depth + 1);
      case "div": {
        const box = BOX_KINDS.find((k) => c.has(`box-${k}`));
        if (c.has("box") && box) {
          const inner = this.blocks(el.kids, depth + 1);
          return inner && allows.boxes(L) ? `<div class="box box-${box}">${inner}</div>` : inner;
        }
        if (c.has("cols")) return this.columns(el, depth);
        if (el.attrs.has("data-note-drawing")) return this.drawing(el, depth);
        return this.paragraph(el, "p", depth);
      }
      default:
        // p, section, figure, center…: a paragraph (or a wrapper of blocks).
        return this.paragraph(el, "p", depth);
    }
  }

  private list(el: El, depth: number, nesting = 1): string {
    const L = this.level;
    const task = el.tag === "ul" && el.attrs.get("data-type") === "taskList" && allows.checklists(L);
    const tag = el.tag === "ol" && allows.orderedLists(L) ? "ol" : "ul";
    const items: string[] = [];
    let loose: Node[] = [];
    const flushLoose = () => {
      const inner = this.inline(loose, new Set());
      if (inner) items.push(`<li>${inner}</li>`);
      loose = [];
    };
    for (const k of el.kids) {
      if (typeof k === "string" || (!isBlock(k) && k.tag !== "li")) {
        loose.push(k);
        continue;
      }
      flushLoose();
      if (k.tag === "li") items.push(this.item(k, depth, nesting, task));
      else if ((k.tag === "ul" || k.tag === "ol") && items.length) {
        // A list straight inside a list belongs to the item before it.
        const nested = nesting < 4 ? this.list(k, depth + 1, nesting + 1) : this.flatItems(k, depth + 1);
        items[items.length - 1] = items[items.length - 1].replace(/<\/li>$/, () => `${nested}</li>`);
      } else if (holdsWhole(k)) {
        // A picture or file between two items: an item of its own.
        items.push(this.item({ tag: "li", attrs: new Map(), kids: [k] }, depth, nesting, task));
      } else {
        const inner = this.inline([k], new Set());
        if (inner) items.push(`<li>${inner}</li>`);
      }
    }
    flushLoose();
    const body = items.filter(Boolean).join("");
    // A list that goes on from the slide or the text before it: "3." first.
    const start = tag === "ol" && el.tag === "ol" ? whole(el.attrs.get("start"), 99) : null;
    return body ? `<${tag}${task ? ' data-type="taskList"' : ""}${start && start !== "1" ? ` start="${start}"` : ""}>${body}</${tag}>` : "";
  }

  /** Items of a list nested too deep, as plain items (with their pictures and files). */
  private flatItems(el: El, depth: number): string {
    return el.kids
      .filter((k): k is El => typeof k !== "string" && k.tag === "li")
      .map((li) => this.inline(li.kids, new Set()) + this.wholes(li.kids, depth))
      .filter(Boolean)
      .map((t) => `<li>${t}</li>`)
      .join("");
  }

  /** The pictures, files, videos and math blocks anywhere inside, in order. */
  private wholes(kids: Node[], depth: number): string {
    return kids.map((k) => (typeof k === "string" ? "" : isWhole(k) ? this.block(k, depth + 1) : this.wholes(k.kids, depth))).join("");
  }

  /** Blocks an item keeps as they are, where the level allows them; other blocks become lines of the item. */
  private keepsShape(el: El): boolean {
    const L = this.level;
    const c = classes(el);
    if (el.tag === "table") return allows.tables(L);
    if (el.tag === "blockquote") return allows.quote(L);
    if (el.tag === "details") return allows.collapsible(L);
    if (el.tag === "hr") return allows.divider(L);
    if (el.tag !== "div") return false;
    return (c.has("cols") && allows.columns(L)) || (c.has("box") && BOX_KINDS.some((k) => c.has(`box-${k}`)) && allows.boxes(L));
  }

  private item(li: El, depth: number, nesting: number, task: boolean): string {
    // Inline text, paragraphs inside the item (joined with line breaks), nested
    // lists, and what stays whole (pictures, files, videos, math, tables, boxes…),
    // in the order they come.
    let out = "";
    let afterText = false;
    const addText = (t: string) => {
      if (!t.trim()) return;
      out += afterText ? `<br>${t}` : t;
      afterText = true;
    };
    const addBlock = (html: string) => {
      if (!html) return;
      out += html;
      afterText = false;
    };
    const walk = (kids: Node[]) => {
      let run: Node[] = [];
      const flush = () => {
        addText(this.inline(run, new Set()));
        run = [];
      };
      for (const k of kids) {
        if (typeof k === "string") run.push(k);
        else if (k.tag === "ul" || k.tag === "ol") {
          flush();
          addBlock(nesting < 4 ? this.list(k, depth + 1, nesting + 1) : this.flatItems(k, depth + 1));
        } else if (isWhole(k)) {
          flush();
          const html = this.block(k, depth + 1);
          // What this level shows as words instead (a link, a caption) is a line of the item.
          const words = /^<p>([\s\S]*)<\/p>$/.exec(html);
          if (words) addText(words[1]);
          else addBlock(html);
        } else if (this.keepsShape(k)) {
          flush();
          addBlock(this.block(k, depth + 1));
        } else if (isBlock(k) || holdsWhole(k)) {
          flush();
          walk(k.kids);
        } else if (k.tag === "label" || k.tag === "input") {
          // A checklist's checkbox: the item's data-checked says it.
        } else run.push(k);
      }
      flush();
    };
    walk(li.kids);
    if (!out) return "";
    const checked = task ? ` data-checked="${li.attrs.get("data-checked") === "true" ? "true" : "false"}"` : "";
    return `<li${checked}>${out}</li>`;
  }

  private table(el: El, depth: number): string {
    // Every row, wherever it sits (thead, tbody, tfoot or straight in the table).
    const rows: El[] = [];
    const findRows = (n: El) => {
      for (const k of n.kids) {
        if (typeof k === "string") continue;
        if (k.tag === "tr") rows.push(k);
        else if (["thead", "tbody", "tfoot"].includes(k.tag)) findRows(k);
      }
    };
    findRows(el);
    if (!allows.tables(this.level)) {
      return rows
        .map((r) => this.inline(r.kids.filter((k): k is El => typeof k !== "string" && (k.tag === "td" || k.tag === "th")).flatMap((cell, i) => (i ? [" | ", cell] : [cell])), new Set()))
        .filter(Boolean)
        .map((t) => `<p>${t}</p>`)
        .join("");
    }
    const out = rows
      .slice(0, 500)
      .map((r) => {
        const cells = r.kids
          .filter((k): k is El => typeof k !== "string" && (k.tag === "td" || k.tag === "th"))
          .slice(0, 50)
          .map((cell) => {
            const span = (name: string) => {
              const v = Number(cell.attrs.get(name));
              return Number.isInteger(v) && v > 1 && v <= 50 ? ` ${name}="${v}"` : "";
            };
            const width = /^\d{1,4}$/.test(cell.attrs.get("data-colwidth") ?? "") ? ` data-colwidth="${Number(cell.attrs.get("data-colwidth"))}"` : "";
            const body = cell.kids.some(isBlock) ? this.blocks(cell.kids, depth + 1) : this.inline(cell.kids, new Set());
            const inner = body && !body.startsWith("<") ? `<p>${body}</p>` : body.startsWith("<p") || body.startsWith("<h") || body.startsWith("<ul") || body.startsWith("<ol") || body === "" ? body : `<p>${body}</p>`;
            return `<${cell.tag}${span("colspan")}${span("rowspan")}${width}>${inner}</${cell.tag}>`;
          })
          .join("");
        return cells ? `<tr>${cells}</tr>` : "";
      })
      .filter(Boolean)
      .join("");
    return out ? `<table><tbody>${out}</tbody></table>` : "";
  }

  /** A drawing and its words, always as many as it has places for. */
  private drawing(el: El, depth: number): string {
    const name = el.attrs.get("data-note-drawing");
    if (!allows.drawings(this.level) || !isNoteDrawing(name)) return this.blocks(el.kids, depth + 1);
    const lines: string[] = [];
    const walk = (kids: Node[]) => {
      for (const k of kids) {
        if (typeof k === "string") continue;
        if (k.tag === "p") lines.push(this.inline(k.kids, new Set()).trim());
        else walk(k.kids);
      }
    };
    walk(el.kids);
    // An empty one keeps its place, so the ones after it keep theirs.
    const words = Array.from({ length: NOTE_DRAWINGS[name].words }, (_, i) => `<p>${lines[i] || "\u00a0"}</p>`);
    return `<div data-note-drawing="${name}">${words.join("")}</div>`;
  }

  private columns(el: El, depth: number): string {
    const cols = el.kids.filter((k): k is El => typeof k !== "string" && k.tag === "div" && classes(k).has("col")).slice(0, 2);
    const inners = cols.map((c) => this.blocks(c.kids, depth + 1));
    if (!allows.columns(this.level) || cols.length !== 2) return inners.join("") || this.blocks(el.kids, depth + 1);
    return `<div class="cols">${inners.map((t) => `<div class="col">${t}</div>`).join("")}</div>`;
  }

  private embed(el: El): string {
    const start = Number(el.attrs.get("data-start"));
    const end = Number(el.attrs.get("data-end"));
    const e: Embed = {
      provider: (el.attrs.get("data-embed") ?? "") as Embed["provider"],
      id: el.attrs.get("data-id") ?? "",
      title: cleanTitle(el.attrs.get("data-title") ?? ""),
      aspect: validAspect(el.attrs.get("data-aspect")) ? (el.attrs.get("data-aspect") as Embed["aspect"]) : "16:9",
      start: el.attrs.has("data-start") && Number.isInteger(start) && start >= 0 && start <= 86400 ? start : null,
      end: el.attrs.has("data-end") && Number.isInteger(end) && end > 0 && end <= 86400 ? end : null,
    };
    if (!validEmbed(e)) return "";
    if (!allows.embed(this.level, e)) {
      // Not at this level: a plain link to it instead, so nothing is lost.
      const page = embedPageUrl(e);
      return page ? `<p><a href="${escapeAttr(page)}" target="_blank" rel="noopener noreferrer">${escapeText(e.title || PROVIDER_LABELS[e.provider])}</a></p>` : "";
    }
    const attrs = [
      `data-embed="${e.provider}"`,
      `data-id="${escapeAttr(e.id)}"`,
      e.title ? `data-title="${escapeAttr(e.title)}"` : "",
      `data-aspect="${e.aspect}"`,
      e.start !== null ? `data-start="${e.start}"` : "",
      e.end !== null && (e.start === null || e.end > e.start) ? `data-end="${e.end}"` : "",
    ].filter(Boolean);
    return `<div ${attrs.join(" ")}></div>`;
  }

  /** Inline content: text and formatting. Blocks met here give up their text. */
  inline(kids: Node[], marks: Marks): string {
    const out: string[] = [];
    for (const k of kids) {
      if (typeof k === "string") {
        const t = k.replace(/\u200b/g, "").replace(/[\t\n\r ]+/g, " ");
        if (t) out.push(escapeText(t));
        continue;
      }
      out.push(this.inlineEl(k, marks));
    }
    return tidyInline(out.join(""));
  }

  private wrap(tag: string, open: string, el: El, marks: Marks): string {
    if (marks.has(tag)) return this.inline(el.kids, marks);
    const next = new Set(marks).add(tag);
    const inner = this.inline(el.kids, next);
    return inner.trim() ? `${open}${inner}</${tag}>` : inner;
  }

  private inlineEl(el: El, marks: Marks): string {
    const L = this.level;
    const c = classes(el);
    if (el.attrs.has("data-blank")) {
      // A blank carries only its number; its answers live in the teacher-only key.
      if (!allows.blanks(L) || this.blanks >= MAX_BLANKS) return "";
      this.blanks += 1;
      return `<span data-blank="${this.blanks}"></span>`;
    }
    if (el.attrs.has("data-math")) {
      const tex = cleanLatex(el.attrs.get("data-math"));
      return tex ? `<span data-math="${escapeAttr(tex)}"></span>` : "";
    }
    if (isBlockMath(el) || isEmbed(el)) return "";
    if (el.attrs.has("data-fill") && allows.fills(L)) return this.fill(el, marks);
    switch (el.tag) {
      case "br":
        return "<br>";
      case "strong":
      case "b":
        if (/font-weight:(normal|[1-5]00)/.test(style(el))) return this.styled(el, marks);
        return this.wrap("strong", "<strong>", el, marks);
      case "em":
      case "i":
        return this.wrap("em", "<em>", el, marks);
      case "u":
      case "ins":
        return this.wrap("u", "<u>", el, marks);
      case "s":
      case "strike":
      case "del":
        return allows.strike(L) ? this.wrap("s", "<s>", el, marks) : this.inline(el.kids, marks);
      case "sub":
        return marks.has("sup") ? this.inline(el.kids, marks) : this.wrap("sub", "<sub>", el, marks);
      case "sup":
        return marks.has("sub") ? this.inline(el.kids, marks) : this.wrap("sup", "<sup>", el, marks);
      case "mark": {
        const hl = HIGHLIGHTS.find((h) => c.has(`hl-${h}`)) ?? "yellow";
        return allows.colors(L) ? this.wrap("mark", `<mark class="hl-${hl}">`, el, marks) : this.inline(el.kids, marks);
      }
      case "a":
        return this.link(el, marks);
      case "img": {
        if (!allows.pictures(L)) return "";
        const src = safeImageUrl(el.attrs.get("src") ?? "");
        if (!src) return "";
        const alt = (el.attrs.get("alt") ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
        return `<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}">`;
      }
      case "span": {
        const color = TEXT_COLORS.find((t) => c.has(`tc-${t}`));
        if (color && allows.colors(L)) return this.wrap("span", `<span class="tc-${color}">`, el, marks);
        return this.styled(el, marks);
      }
      default:
        if (isBlock(el)) {
          // A block inside inline text (a paragraph in a cell or an item): its text, on its own line.
          const inner = this.inline(el.kids, marks);
          return inner ? ` ${inner} ` : "";
        }
        return this.inline(el.kids, marks); // unknown: dropped, its text kept
    }
  }

  /** A word to fill in; one already emptied stays a line. */
  private fill(el: El, marks: Marks): string {
    if (marks.has("fill")) return this.inline(el.kids, marks);
    const inner = this.inline(el.kids, new Set(marks).add("fill"));
    if (!inner.trim()) {
      const width = whole(el.attrs.get("data-fill"), FILL_WIDEST);
      return width ? `<span data-fill="${width}"></span>` : inner;
    }
    if (!this.emptied) return `<span data-fill>${inner}</span>`;
    const words = decodeEntities(inner.replace(/<span data-math="([^"]*)"><\/span>/g, "$1").replace(/<[^>]+>/g, "")).trim();
    // In steps, so its length doesn't give a word away.
    return `<span data-fill="${Math.min(FILL_WIDEST, Math.max(8, Math.ceil(words.length / 4) * 4))}"></span>`;
  }

  /** Formatting pasted text gives by style ("font-weight:700" from Google Docs). */
  private styled(el: El, marks: Marks): string {
    const css = style(el);
    const tags: [string, string][] = [];
    if (/font-weight:(bold|bolder|[6-9]00)/.test(css)) tags.push(["strong", "<strong>"]);
    if (/font-style:(italic|oblique)/.test(css)) tags.push(["em", "<em>"]);
    if (/text-decoration(-line)?:[^;]*underline/.test(css)) tags.push(["u", "<u>"]);
    if (allows.strike(this.level) && /text-decoration(-line)?:[^;]*line-through/.test(css)) tags.push(["s", "<s>"]);
    if (/vertical-align:sub/.test(css)) tags.push(["sub", "<sub>"]);
    else if (/vertical-align:super/.test(css)) tags.push(["sup", "<sup>"]);
    const fresh = tags.filter(([t]) => !marks.has(t));
    const next = new Set(marks);
    for (const [t] of fresh) next.add(t);
    const inner = this.inline(el.kids, next);
    if (!inner.trim()) return inner;
    return fresh.map(([, o]) => o).join("") + inner + fresh.map(([t]) => `</${t}>`).reverse().join("");
  }

  private link(el: El, marks: Marks): string {
    if (marks.has("a")) return this.inline(el.kids, marks);
    const next = new Set(marks).add("a");
    const inner = this.inline(el.kids, next);
    if (!inner.trim()) return inner;
    const item = /^([a-z]+):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(el.attrs.get("data-item") ?? "");
    if (item && (ITEM_KINDS as readonly string[]).includes(item[1])) {
      return `<a data-item="${item[1]}:${item[2]}" href="/go/${item[1]}/${item[2]}">${inner}</a>`;
    }
    const href = safeLinkUrl(el.attrs.get("href") ?? "");
    if (!href) return inner;
    return `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
  }
}

/** Spaces at the edges of a line go; doubled spaces between pieces become one. */
function tidyInline(html: string): string {
  return html.replace(/ {2,}/g, " ");
}

/** Drop empty paragraphs and items, trailing line breaks, and spaces at the start and end of blocks. */
function tidy(html: string): string {
  let s = html;
  for (let i = 0; i < 6; i += 1) {
    const before = s;
    s = s
      .replace(/<(p|h[2-4]|li|td|th|summary)((?: [^>]*)?)> +/g, "<$1$2>")
      .replace(/ +<\/(p|h[2-4]|li|td|th|summary)>/g, "</$1>")
      .replace(/(<br>)+(<\/(p|h[2-4]|li|td|th)>)/g, "$2")
      .replace(/<(p|h[2-4]|li)((?: [^>]*)?)>(<br>)+/g, "<$1$2>")
      .replace(/<(strong|em|u|s|sub|sup|mark|span)\b(?![^>]*data-(math|blank|fill="))[^>]*>( |&nbsp;)*<\/\1>/g, "")
      .replace(/<(p|h[2-4])((?: [^>]*)?)>( )*<\/\1>/g, "")
      .replace(/<li( data-checked="(true|false)")?>( )*<\/li>/g, "")
      .replace(/<(ul|ol)( data-type="taskList"| start="\d+")?><\/\1>/g, "")
      .replace(/<blockquote><\/blockquote>/g, "")
      .replace(/<div class="box box-[a-z]+"><\/div>/g, "");
    if (s === before) break;
  }
  return s.trim();
}

/** Make rich text safe for a level: only that level's tags and attributes, every tag closed. Empty gives "". */
export function sanitizeRich(input: string | null | undefined, level: RichLevel): string {
  if (!input) return "";
  const html = input.length > INPUT_MAX_LENGTH ? input.slice(0, INPUT_MAX_LENGTH) : input;
  const tree = parse(html);
  return tidy(new Writer(level).blocks(tree.kids));
}

/** Notes as the handout has them before the answer key: every word to fill in is gone, and a line is there. */
export function emptyFills(input: string | null | undefined): string {
  return input ? tidy(new Writer("full", true).blocks(parse(input.slice(0, INPUT_MAX_LENGTH)).kids)) : "";
}

/** The words only, for previews, CSV, emails and Canvas sync: formatting dropped, math as its LaTeX. */
export function richToPlain(html: string | null | undefined, level: RichLevel = "full"): string {
  const safe = sanitizeRich(html, level);
  if (!safe) return "";
  return decodeEntities(
    safe
      .replace(/<span data-math="([^"]*)"><\/span>/g, (_, t: string) => ` ${t} `)
      .replace(/<span data-blank="(\d+)"><\/span>/g, "[blank $1]")
      .replace(/<span data-fill="\d+"><\/span>/g, "____")
      .replace(/<div data-math-block="([^"]*)"><\/div>/g, (_, t: string) => `\n${t}\n`)
      .replace(/<div data-embed="[^"]*"[^>]*data-title="([^"]*)"[^>]*><\/div>/g, "\n$1\n")
      .replace(/<div data-picture="([^"]*)"><\/div>/g, "\n[[picture:$1]]\n")
      .replace(/<div data-file-picture="[^"]*" data-alt="([^"]*)" data-caption="([^"]*)"[^>]*><\/div>/g, (_, alt: string, cap: string) => `\n${cap || alt}\n`)
      .replace(/<div data-file="[^"]*" data-name="([^"]*)"[^>]*><\/div>/g, "\n$1\n")
      .replace(/<img [^>]*alt="([^"]*)"[^>]*>/g, " $1 ")
      // In a list item, a table or box can come straight after its words.
      .replace(/([^>\n])<(table|blockquote|details|hr|div class)\b/g, "$1\n<$2")
      .replace(/<\/p><\/(td|th)>/g, "</$1>")
      .replace(/<\/(td|th)>/g, " | ")
      .replace(/<br>|<hr>|<\/(p|li|h[2-4]|tr|summary|blockquote|div)>/g, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/ \| \n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}
