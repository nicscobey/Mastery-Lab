// Rich text (docs/one-page-builder-design.md §4.2 "Instructions"): bold,
// italic, underline, subscript, superscript, bulleted and numbered lists,
// links and images. Stored as HTML that has been through sanitizeRichText(),
// and sanitized again whenever it's rendered, so nothing but this small set
// of tags ever reaches a page.
//
// The sanitizer is our own allowlist, with no DOM, so it runs the same on the
// server (saving) and in the browser (the editor):
//   - The input is read as tags and text. Every piece of text is decoded and
//     escaped again, so anything that isn't an allowed tag ends up as text.
//   - Allowed tags are rebuilt from scratch with only their allowed
//     attributes: a href (http, https, mailto), img src (https) and alt.
//   - Synonyms are mapped (b → strong, i → em, div and headings → p); other
//     tags are dropped but their text is kept, except script, style and the
//     like, whose contents are dropped too.
//   - Text that isn't inside a paragraph or list gets its own paragraph, and
//     every tag that's opened is closed.

export const RICH_TEXT_MAX_LENGTH = 20_000;
const INPUT_MAX_LENGTH = 200_000;

type Tag = "p" | "br" | "strong" | "em" | "u" | "sub" | "sup" | "ul" | "ol" | "li" | "a" | "img";

const INLINE_TAGS = new Set<string>(["strong", "em", "u", "sub", "sup", "a", "img"]);
const SYNONYMS: Record<string, Tag> = {
  p: "p",
  div: "p",
  h1: "p",
  h2: "p",
  h3: "p",
  h4: "p",
  h5: "p",
  h6: "p",
  blockquote: "p",
  br: "br",
  strong: "strong",
  b: "strong",
  em: "em",
  i: "em",
  u: "u",
  ins: "u",
  sub: "sub",
  sup: "sup",
  ul: "ul",
  ol: "ol",
  li: "li",
  a: "a",
  img: "img",
};

/** Dropped with everything inside them. */
const DROP_WITH_CONTENT = new Set([
  "script",
  "style",
  "template",
  "noscript",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
  "textarea",
  "select",
  "head",
  "title",
  "xml",
]);

/** Formatting that pasted text gives by style ("font-weight:700" from Google Docs) rather than by tag. */
function styleTags(style: string): Tag[] {
  const css = style.toLowerCase().replace(/\s+/g, "");
  const tags: Tag[] = [];
  const weight = /font-weight:(bold|bolder|[6-9]00)/.exec(css);
  if (weight) tags.push("strong");
  if (/font-style:(italic|oblique)/.test(css)) tags.push("em");
  if (/text-decoration(-line)?:[^;]*underline/.test(css)) tags.push("u");
  if (/vertical-align:sub/.test(css)) tags.push("sub");
  else if (/vertical-align:super/.test(css)) tags.push("sup");
  return tags;
}

const BLOCK = new Set<Tag>(["p", "ul", "ol", "li"]);
const VOID = new Set<Tag>(["br", "img"]);

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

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

function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(text: string): string {
  return escapeText(text).replace(/"/g, "&quot;");
}

/** A link we allow: http(s) or mailto, with no control characters. */
export function safeLinkUrl(raw: string): string | null {
  const url = raw.trim().replace(/[\u0000-\u001f\u007f\s]+/g, "");
  if (!url || url.length > 2000) return null;
  if (/^mailto:[^@\s]+@[^@\s]+$/i.test(url)) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.href;
  } catch {
    return null;
  }
}

/** An image we allow: https only. */
export function safeImageUrl(raw: string): string | null {
  const url = safeLinkUrl(raw);
  return url && url.startsWith("https://") ? url : null;
}

function readAttributes(source: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const re = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    const name = m[1].toLowerCase();
    if (!attrs.has(name)) attrs.set(name, decodeEntities(m[2] ?? m[3] ?? m[4] ?? ""));
  }
  return attrs;
}

/** Make rich text safe: the result only has the allowed tags and attributes. Empty text gives "". */
export function sanitizeRichText(input: string | null | undefined): string {
  if (!input) return "";
  const html = input.length > INPUT_MAX_LENGTH ? input.slice(0, INPUT_MAX_LENGTH) : input;
  const out: string[] = [];
  const stack: Tag[] = [];
  let autoP = false; // a <p> we opened for loose text
  let dropping: string | null = null;
  let pendingSpace = false;
  // What each open <span> (or <b style="font-weight:normal">) turned into.
  const spans: Tag[][] = [];

  const inList = () => stack.some((t) => t === "ul" || t === "ol");
  const openBlockCount = () => stack.filter((t) => BLOCK.has(t)).length;

  const close = (tag: Tag) => {
    const at = stack.lastIndexOf(tag);
    if (at < 0) return;
    while (stack.length > at) out.push(`</${stack.pop()}>`);
    if (tag === "p") autoP = false;
  };
  const closeAutoP = () => {
    if (autoP) close("p");
  };
  /** Inline content needs a block around it. */
  const ensureBlock = () => {
    if (openBlockCount() === 0) {
      out.push("<p>");
      stack.push("p");
      autoP = true;
    }
  };
  const emitText = (raw: string) => {
    // Zero-width spaces are the editor's caret helpers, never content.
    const text = decodeEntities(raw).replace(/\u200b/g, "").replace(/[\t\n\r ]+/g, " ");
    if (!text) return;
    if (text === " ") {
      pendingSpace = openBlockCount() > 0;
      return;
    }
    // Text directly inside a list (not in an item) goes in an item.
    const top = stack[stack.length - 1];
    if (top === "ul" || top === "ol") {
      if (!text.trim()) return;
      out.push("<li>");
      stack.push("li");
    }
    ensureBlock();
    if (pendingSpace && !/^\s/.test(text)) out.push(" ");
    pendingSpace = false;
    out.push(escapeText(text));
  };

  const tagRe = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<[!?][^>]*>?|<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let last = 0;
  for (let m = tagRe.exec(html); m; m = tagRe.exec(html)) {
    if (m.index > last && !dropping) emitText(html.slice(last, m.index));
    last = tagRe.lastIndex;
    const name = m[1]?.toLowerCase();
    if (!name) continue; // a comment, doctype or processing instruction
    const closing = m[0][1] === "/";
    if (dropping) {
      if (closing && name === dropping) dropping = null;
      continue;
    }
    if (DROP_WITH_CONTENT.has(name)) {
      if (!closing && !/\/\s*$/.test(m[2] ?? "")) dropping = name;
      continue;
    }
    if (name === "span" || ((name === "b" || name === "strong") && /font-weight\s*:\s*(normal|[1-5]00)/i.test(m[2] ?? ""))) {
      if (closing) {
        for (const t of (spans.pop() ?? []).reverse()) close(t);
        continue;
      }
      const opened: Tag[] = [];
      for (const t of styleTags(readAttributes(m[2] ?? "").get("style") ?? "")) {
        if (stack.includes(t)) continue;
        ensureBlock();
        out.push(`<${t}>`);
        stack.push(t);
        opened.push(t);
      }
      spans.push(opened);
      continue;
    }
    const tag = SYNONYMS[name];
    if (!tag) continue; // unknown: dropped, its text kept
    // A space between two inline pieces ("<b>bold</b> <i>italic</i>") is
    // kept; between blocks it isn't.
    if (pendingSpace && !closing && INLINE_TAGS.has(tag)) out.push(" ");
    pendingSpace = false;

    if (closing) {
      if (VOID.has(tag)) continue;
      if (tag === "p") {
        // </p>, </div>, </h2>: close the paragraph we're in, if any.
        if (stack.includes("p")) close("p");
        continue;
      }
      close(tag);
      continue;
    }

    const attrs = readAttributes(m[2] ?? "");
    switch (tag) {
      case "p": {
        if (stack.includes("li")) {
          // A paragraph inside a list item: a line break instead.
          if (out[out.length - 1] !== "<li>") out.push("<br>");
          break;
        }
        if (stack.includes("p")) close("p");
        while (stack.length) {
          const top = stack[stack.length - 1];
          if (top === "ul" || top === "ol") break;
          out.push(`</${stack.pop()}>`);
        }
        if (inList()) break; // a paragraph directly inside a list: its text becomes an item
        out.push("<p>");
        stack.push("p");
        autoP = false;
        break;
      }
      case "ul":
      case "ol": {
        closeAutoP();
        if (stack.includes("p") && !stack.includes("li")) close("p");
        // A list inside a list must sit in an item.
        const top = stack[stack.length - 1];
        if (top === "ul" || top === "ol") {
          out.push("<li>");
          stack.push("li");
        }
        if (stack.filter((t) => t === "ul" || t === "ol").length >= 4) break; // too deep: flatten
        out.push(`<${tag}>`);
        stack.push(tag);
        break;
      }
      case "li": {
        if (!inList()) {
          // An item with no list: a paragraph.
          if (stack.includes("p")) close("p");
          out.push("<p>");
          stack.push("p");
          autoP = true;
          break;
        }
        // Close up to the nearest list, then open the item.
        while (stack.length) {
          const top = stack[stack.length - 1];
          if (top === "ul" || top === "ol") break;
          out.push(`</${stack.pop()}>`);
        }
        out.push("<li>");
        stack.push("li");
        break;
      }
      case "br": {
        if (openBlockCount() === 0) break; // a line break between paragraphs adds nothing
        out.push("<br>");
        break;
      }
      case "img": {
        const src = safeImageUrl(attrs.get("src") ?? "");
        if (!src) break;
        const alt = (attrs.get("alt") ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
        ensureBlock();
        out.push(`<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}">`);
        break;
      }
      case "a": {
        const href = safeLinkUrl(attrs.get("href") ?? "");
        if (!href || stack.includes("a")) break; // no link, or a link in a link: text only
        ensureBlock();
        out.push(`<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer">`);
        stack.push("a");
        break;
      }
      default: {
        ensureBlock();
        if (stack.includes(tag)) break; // <strong> in <strong> adds nothing
        out.push(`<${tag}>`);
        stack.push(tag);
      }
    }
  }
  if (last < html.length && !dropping) emitText(html.slice(last));
  while (stack.length) out.push(`</${stack.pop()}>`);

  return tidy(out.join(""));
}

/** Drop empty formatting, empty paragraphs and empty items, and trailing line breaks. */
function tidy(html: string): string {
  let s = html;
  for (let i = 0; i < 5; i += 1) {
    const before = s;
    s = s
      .replace(/<(strong|em|u|sub|sup|a)\b[^>]*>(\s|&nbsp;| )*<\/\1>/g, "")
      .replace(/(<br>)+(<\/(p|li)>)/g, "$2")
      .replace(/<(p|li)>(<br>)+/g, "<$1>")
      .replace(/<li>(\s| )*<\/li>/g, "")
      .replace(/<(ul|ol)>(\s)*<\/\1>/g, "")
      .replace(/<p>(\s| )*<\/p>/g, "");
    if (s === before) break;
  }
  return s.trim();
}

/** The words only (for "is it empty?", previews and screen-reader summaries). */
export function richTextToPlain(html: string | null | undefined): string {
  if (!html) return "";
  return decodeEntities(
    sanitizeRichText(html)
      .replace(/<img [^>]*alt="([^"]*)"[^>]*>/g, " $1 ")
      .replace(/<br>|<\/(p|li)>/g, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/** Plain text (today's instructions and descriptions) as rich text: each line a paragraph. */
export function plainToRichText(text: string | null | undefined): string {
  if (!text) return "";
  return sanitizeRichText(
    text
      .split(/\r?\n/)
      .map((line) => `<p>${escapeText(line)}</p>`)
      .join(""),
  );
}
