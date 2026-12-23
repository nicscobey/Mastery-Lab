// A New Quizzes stimulus (a "text_only_question" item that other items point
// to with "parent_stimulus_item_ident") → a STEMwise passage (K5, K6).
// The text stays rich: cleaned to the Question level, so tables, lists and
// other links stay. Canvas equation pictures become math. Links into Canvas
// keep only their words (they'd lead nowhere), and pictures stay as their
// words for now: a passage can't hold uploaded pictures yet. A video or
// activity from a site STEMwise can show stays on the page (lib/embeds.ts);
// one from any other website becomes a link.

import { QUESTION_EMBEDS, readEmbed } from "@/lib/embeds";
import { richToPlain, sanitizeRich } from "@/lib/rich-text-levels";
import { attribute, decodeEntities, equationOf, HTML_MAX } from "./html-text";
import { below, child, type XmlNode } from "./xml";

export type PassageNote = "links" | "pictures" | "media" | "formula" | "site";

export type CoursePassage = {
  /** The stimulus item's ident: what its questions' parent_stimulus_item_ident says. */
  sourceId: string;
  title: string;
  html: string;
  text: string;
  notes: PassageNote[];
};

/** The database's limits (question_passages). */
export const PASSAGE_LIMITS = { title: 200, html: 200_000, text: 100_000 } as const;

const escapeText = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (t: string) => escapeText(t).replace(/"/g, "&quot;");

/** A link that only works inside Canvas: its own placeholders, a course address, or a path with no website. */
export function isCanvasLink(href: string): boolean {
  const h = href.trim();
  if (!h || h.startsWith("#")) return false;
  if (/\$(CANVAS_[A-Z_]+|WIKI_REFERENCE|IMS-CC-FILEBASE)\$|%24(CANVAS_[A-Z_]+|WIKI_REFERENCE|IMS-CC-FILEBASE)%24/i.test(h)) return true;
  if (/^(mailto|tel):/i.test(h)) return false;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(h) && !h.startsWith("//")) return true;
  return /instructure\.com|\/courses\/\d+/i.test(h);
}

const DROP = /^(iframe|video|audio|object|embed|script|style|svg|canvas|picture|source|track|noscript|template)$/i;
const CONTAINER = /^(iframe|video|audio|object|script|style|svg|canvas|noscript|template)$/i;

/** A frame in the passage: the video or activity itself, a link to it, or null when it only works inside Canvas. */
function frame(attrs: string, title: string): { html: string; link: boolean } | null {
  const src = (attribute(attrs, "src") ?? "").trim().replace(/^\/\//, "https://");
  if (!src || isCanvasLink(src)) return null;
  const read = readEmbed(src);
  const name = escapeAttr((attribute(attrs, "title") ?? "").trim() || title);
  if (read.kind === "embed" && QUESTION_EMBEDS.includes(read.embed.provider)) {
    const { provider, id, aspect, start, end } = read.embed;
    const times = `${start !== null ? ` data-start="${start}"` : ""}${end !== null ? ` data-end="${end}"` : ""}`;
    return { html: `<div data-embed="${provider}" data-id="${escapeAttr(id)}" data-title="${name}" data-aspect="${aspect}"${times}></div>`, link: false };
  }
  if (read.kind === "none" || !/^https:/i.test(src)) return null;
  return { html: `<p><a href="${escapeAttr(src)}">${name || escapeText(new URL(src).hostname)}</a></p>`, link: true };
}

/** Canvas's passage HTML → Question-level rich text, and what had to change. `title`: a name for a video or activity that has none. */
export function cleanPassageHtml(source: string, title = ""): { html: string; notes: PassageNote[] } {
  const notes = new Set<PassageNote>();
  const input = source.length > HTML_MAX * 2 ? source.slice(0, HTML_MAX * 2) : source;
  const out: string[] = [];
  const links: boolean[] = [];
  let hidden = 0;
  let hiddenTag = "";
  const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>|<!--[\s\S]*?-->/g;
  let at = 0;
  for (let m = tag.exec(input); m; m = tag.exec(input)) {
    if (!hidden) out.push(input.slice(at, m.index));
    at = m.index + m[0].length;
    if (!m[2]) continue;
    const closing = m[1] === "/";
    const name = m[2].toLowerCase();
    const attrs = m[3];
    if (hidden) {
      if (name === hiddenTag) hidden += closing ? -1 : attrs.trim().endsWith("/") ? 0 : 1;
      continue;
    }
    if (name === "img") {
      const tex = equationOf(attrs);
      if (tex) out.push(`<span data-math="${escapeAttr(tex)}"></span>`);
      else if (tex === "") notes.add("formula");
      else if ((attribute(attrs, "src") ?? "").trim()) {
        notes.add("pictures");
        const words = (attribute(attrs, "alt") ?? attribute(attrs, "title") ?? "").replace(/\s+/g, " ").trim();
        if (words) out.push(` [${escapeText(words)}] `);
      }
      continue;
    }
    if (name === "a") {
      if (closing) {
        if (links.pop() ?? true) out.push("</a>");
      } else {
        const href = attribute(attrs, "href") ?? "";
        const keep = !!href && !isCanvasLink(href);
        if (!keep && href) notes.add("links");
        links.push(keep);
        if (keep) out.push(m[0]);
      }
      continue;
    }
    if (DROP.test(name)) {
      const framed = name === "iframe" && !closing ? frame(attrs, title) : null;
      if (framed) out.push(framed.html);
      if (framed?.link) notes.add("site");
      else if (!framed && !(name === "iframe" && closing)) notes.add(name === "svg" || name === "canvas" ? "pictures" : "media");
      if (!closing && CONTAINER.test(name) && !attrs.trim().endsWith("/")) {
        hidden = 1;
        hiddenTag = name;
      }
      continue;
    }
    out.push(m[0]);
  }
  if (!hidden) out.push(input.slice(at));
  return { html: sanitizeRich(out.join(""), "question"), notes: [...notes] };
}

/** The passage a stimulus item makes, or null when it has nothing to show. */
export function readPassage(item: XmlNode): CoursePassage | null {
  const sourceId = (item.attrs.ident ?? "").slice(0, 100);
  const parts: string[] = [];
  for (const t of below(child(child(item, "presentation"), "material"), "mattext")) {
    if ((t.attrs.texttype ?? "").toLowerCase() === "text/html") parts.push(t.text);
    else if (t.text.trim()) parts.push(`<p>${escapeText(t.text.trim())}</p>`);
  }
  const name = decodeEntities(item.attrs.title ?? "").replace(/\s+/g, " ").trim().slice(0, PASSAGE_LIMITS.title).trim();
  const { html, notes } = cleanPassageHtml(parts.join("\n"), name || "Activity");
  const text = richToPlain(html, "question");
  if (!sourceId || (!text.trim() && !/<(table|span[^>]*data-math)/.test(html))) return null;
  if (html.length > PASSAGE_LIMITS.html || text.length > PASSAGE_LIMITS.text) return null;
  const title =
    name ||
    text.replace(/\s+/g, " ").slice(0, 60).trim() ||
    "Passage";
  return { sourceId, title, html, text, notes };
}
