// Showing rich text (docs/resources-design.md §1, §2): sanitize for the level,
// then draw what's stored as data. An embed node becomes a sandboxed frame
// STEMwise builds from the provider's template, with "Can't see it? Open it
// in a new tab" under it; a math node becomes the math renderer's output
// (KaTeX in the page; its LaTeX as text where there's no renderer).
//
// Pure: no server or browser APIs (unit tests: lib/test/rich-render.test.ts).

import { embedPageUrl, embedSandbox, embedSrc, PROVIDER_LABELS, type Aspect, type Embed } from "@/lib/embeds";
import { drawingSrc, isNoteDrawing, NOTE_DRAWINGS } from "@/lib/note-drawings";
import type { PictureMap } from "@/lib/question-pictures";
import { sanitizeRich, type RichLevel } from "@/lib/rich-text-levels";

/** Draws LaTeX as HTML (KaTeX's renderToString with mhchem), or null if it can't. */
export type MathRenderer = (tex: string, display: boolean) => string | null;

const unescape = (t: string) => t.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const escapeText = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (t: string) => escapeText(t).replace(/"/g, "&quot;");

const ASPECT_CLASS: Record<Aspect, string> = { "16:9": "aspect-16-9", "4:3": "aspect-4-3", "1:1": "aspect-1-1", "3:4": "aspect-3-4", doc: "aspect-doc" };

/** The stored embed node's attributes, read back (they were checked when sanitized). */
function embedOf(attrs: string): Embed | null {
  const get = (name: string) => {
    const m = new RegExp(`\\s${name}="([^"]*)"`).exec(` ${attrs}`);
    return m ? unescape(m[1]) : null;
  };
  const provider = get("data-embed");
  const id = get("data-id");
  if (!provider || !id) return null;
  const start = get("data-start");
  const end = get("data-end");
  return {
    provider: provider as Embed["provider"],
    id,
    title: get("data-title") ?? "",
    aspect: (get("data-aspect") as Aspect | null) ?? "16:9",
    start: start === null ? null : Number(start),
    end: end === null ? null : Number(end),
  };
}

function drawEmbed(e: Embed): string {
  const src = embedSrc(e);
  const page = embedPageUrl(e);
  if (!src) return "";
  const title = e.title || `${PROVIDER_LABELS[e.provider]}`;
  const allow = ["youtube", "vimeo", "loom", "drive"].includes(e.provider) ? ' allow="fullscreen; picture-in-picture; encrypted-media"' : "";
  return (
    `<figure class="embed" data-provider="${e.provider}">` +
    `<div class="embed-frame ${ASPECT_CLASS[e.aspect] ?? "aspect-16-9"}">` +
    `<iframe src="${escapeAttr(src)}" title="${escapeAttr(title)}" sandbox="${embedSandbox(e)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"${allow}></iframe>` +
    `</div>` +
    (page ? `<figcaption><a href="${escapeAttr(page)}" target="_blank" rel="noopener noreferrer">Can't see it? Open it in a new tab</a></figcaption>` : "") +
    `</figure>`
  );
}

function drawMath(tex: string, display: boolean, math: MathRenderer | undefined): string {
  const drawn = math ? math(tex, display) : null;
  if (drawn) return display ? `<div class="math-block">${drawn}</div>` : `<span class="math">${drawn}</span>`;
  // No renderer (plain contexts): the LaTeX itself, readable.
  return display ? `<div class="math-block"><code>${escapeText(tex)}</code></div>` : `<code class="math">${escapeText(tex)}</code>`;
}

/** A stored file (R2) as the page shows it: links made on the server for the person looking (null: couldn't). */
export type ShownFile = { url: string | null; downloadUrl: string | null; name: string; bytes: number; mime: string };
export type FileMap = Record<string, ShownFile>;


/** "2.1 MB", "340 KB". */
export function fileSizeText(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** A plain word for the kind of file, from its type. */
export function fileKindText(mime: string): string {
  if (mime === "application/pdf") return "PDF";
  if (mime.startsWith("image/")) return "Picture";
  if (mime.startsWith("audio/")) return "Audio";
  if (mime.startsWith("video/")) return "Video";
  if (/wordprocessingml|msword|opendocument\.text/.test(mime)) return "Document";
  if (/spreadsheetml|ms-excel|opendocument\.spreadsheet|text\/csv/.test(mime)) return "Spreadsheet";
  if (/presentationml|ms-powerpoint|opendocument\.presentation/.test(mime)) return "Slides";
  if (/zip/.test(mime)) return "Zip";
  if (mime === "text/plain") return "Text";
  return "File";
}

/** Opens in the browser itself (a viewer or player); everything else is a download. */
const OPENS_IN_BROWSER = (mime: string) => mime === "application/pdf" || /^(image|audio|video)\//.test(mime) || mime === "text/plain";

/** A stored picture: its shape while it loads, its caption under it. */
function drawFilePicture(id: string, alt: string, caption: string, size: string, w: string | undefined, h: string | undefined, o: PictureOptions): string {
  const f = o.files?.[id];
  const ratio = w && h ? `aspect-ratio: ${w} / ${h}; ` : "";
  const shownAlt = alt || caption || "Picture";
  const cap = caption ? `<figcaption>${caption}</figcaption>` : "";
  if (!f?.url) {
    return `<figure class="file-picture size-${size}"><div role="img" aria-label="${shownAlt}" class="file-picture-missing" style="${ratio}">${
      o.print ? "Picture missing. Reload the page before printing." : "This picture didn't load. Reload the page."
    }</div>${cap}</figure>`;
  }
  return `<figure class="file-picture size-${size}"><img src="${escapeAttr(f.url)}" alt="${shownAlt}"${w && h ? ` width="${w}" height="${h}"` : ""} style="${ratio}" loading="lazy">${cap}</figure>`;
}

/** An attachment: what it is and how big, Open (when the browser can show it) and Download. */
function drawFileCard(id: string, name: string, bytes: number, mime: string, o: PictureOptions): string {
  const f = o.files?.[id];
  const about = `<span class="file-kind">${fileKindText(mime)}</span><span class="file-name">${name}</span><span class="file-size">${fileSizeText(bytes)}</span>`;
  if (o.print) return `<div class="file-card" data-testid="file-card">${about}<span class="file-note">(online)</span></div>`;
  if (!f?.url) return `<div class="file-card" data-testid="file-card">${about}<span class="file-note">This file can't be opened right now. Reload the page.</span></div>`;
  const open = OPENS_IN_BROWSER(mime) ? `<a href="${escapeAttr(f.url)}" target="_blank" rel="noopener noreferrer" class="file-open">Open<span class="sr-only"> ${name} (new tab)</span></a>` : "";
  const download = f.downloadUrl ? `<a href="${escapeAttr(f.downloadUrl)}" class="file-download">Download<span class="sr-only"> ${name}</span></a>` : "";
  return `<div class="file-card" data-testid="file-card">${about}<span class="file-actions">${open}${download}</span></div>`;
}
/** Question pictures (design §1a) and stored files (§3): signed links made on the server, by id. */
export type PictureOptions = {
  pictures?: PictureMap;
  print?: boolean;
  label?: string;
  files?: FileMap;
  /** How a blank (K3) is drawn, by its number; a line to write on otherwise. */
  blank?: (n: number) => string;
  /** How a line on notes' handout is drawn, by its place from 0 and its length in letters: a box to type in, or what was typed. */
  fill?: (n: number, width: number) => string;
  /** Notes' words to fill in are open: on a slide, where they're covered otherwise. */
  open?: boolean;
};

/** A blank where nothing fills it in: a line, and a slot a page can put a box or menu in. */
export const blankSlot = (n: number) =>
  `<span class="blank-slot" data-blank-slot="${n}"><span class="blank-line" aria-label="Blank ${n}">\u2002\u2002\u2002\u2002\u2002\u2002</span></span>`;

/**
 * A question picture: its stored shape while it loads (nothing jumps), at most
 * the width of the text (half the page on paper), larger on a click (the page
 * listens for that: app/ui/question-text.tsx). No link: a plain message.
 */
function drawPicture(id: string, o: PictureOptions): string {
  const p = o.pictures?.[id];
  const width = p?.width ?? 4;
  const height = p?.height ?? 3;
  const alt = escapeAttr(p?.alt.trim() || o.label || "Picture in the question");
  // Without its stored size (nothing was found for it), the message still gets
  // a readable box instead of one 4 pixels wide.
  const box = p
    ? `aspect-ratio: ${width} / ${height}; max-width: min(${o.print ? "50%" : "100%"}, ${width}px)`
    : `aspect-ratio: 4 / 3; width: min(${o.print ? "50%" : "100%"}, 16rem)`;
  if (!p?.url) {
    return `<div role="img" aria-label="${alt}" class="q-picture q-picture-missing" style="${box}" data-testid="question-picture-failed">${
      o.print ? "Picture missing. Reload the page before printing." : "This picture didn't load. Reload the page."
    }</div>`;
  }
  const img = `<img src="${escapeAttr(p.url)}" alt="${alt}" width="${width}" height="${height}" data-picture-id="${id}">`;
  if (o.print) return `<div class="q-picture" style="${box}" data-testid="question-picture">${img}</div>`;
  // On screen it's a button (keyboard too), named like the plain-text picture.
  return `<button type="button" class="q-picture q-picture-open" style="${box}" aria-label="${alt} (open larger)" data-picture-open="" data-testid="question-picture">${img}</button>`;
}

/** A line on the handout to type in (app/ui/write-on-handout.tsx saves it). */
export const fillBox = (n: number, width: number, value: string) =>
  `<input type="text" class="fill-box" data-fill-box maxlength="200" autocomplete="off" aria-label="Blank ${n + 1}" style="width: ${width + 3}ch" value="${escapeAttr(value)}">`;
/** What a student typed there, for paper. */
export const fillTyped = (width: number, value: string) => `<span class="fill-line fill-typed" style="min-width: ${width}ch">${escapeText(value)}</span>`;

/** Sanitized HTML ready for the page: embeds as frames, math drawn, question pictures from their signed links. */
export function renderRich(html: string | null | undefined, level: RichLevel, math?: MathRenderer, pictures?: PictureOptions): string {
  const safe = sanitizeRich(html, level);
  if (!safe) return "";
  let fills = 0;
  return safe
    .replace(/<div data-picture="([0-9a-f-]{36})"><\/div>/g, (_, id: string) => drawPicture(id, pictures ?? {}))
    // Already escaped by the sanitizer, in a fixed order.
    .replace(
      /<div data-file-picture="([0-9a-f-]{36})" data-alt="([^"]*)" data-caption="([^"]*)" data-size="([a-z]+)"(?: data-width="([0-9]+)" data-height="([0-9]+)")?><\/div>/g,
      (_, id: string, alt: string, cap: string, size: string, w?: string, h?: string) => drawFilePicture(id, alt, cap, size, w, h, pictures ?? {}),
    )
    .replace(/<div data-file="([0-9a-f-]{36})" data-name="([^"]*)" data-bytes="([0-9]+)" data-mime="([^"]*)"><\/div>/g, (_, id: string, name: string, bytes: string, mime: string) =>
      drawFileCard(id, name, Number(bytes), mime, pictures ?? {}),
    )
    .replace(/<div (data-embed="[^"]*"[^>]*)><\/div>/g, (_, attrs: string) => {
      const e = embedOf(attrs);
      return e ? drawEmbed(e) : "";
    })
    .replace(/<div data-math-block="([^"]*)"><\/div>/g, (_, tex: string) => drawMath(unescape(tex), true, math))
    .replace(/<span data-math="([^"]*)"><\/span>/g, (_, tex: string) => drawMath(unescape(tex), false, math))
    // Notes' drawings: the picture, then its words around it (app/globals.css puts each in its place).
    .replace(/<div data-note-drawing="([a-z-]+)">/g, (_, name: string) =>
      isNoteDrawing(name) ? `<div class="drawing drawing-${name}">${NOTE_DRAWINGS[name].picture === false ? "" : `<img src="${drawingSrc(name)}" alt="${escapeAttr(NOTE_DRAWINGS[name].about)}">`}` : "<div>",
    )
    // Notes' words to fill in: a line to write on, or the word itself.
    .replace(/<span data-fill="(\d+)"><\/span>/g, (_, n: string) =>
      pictures?.fill ? pictures.fill(fills++, Number(n)) : `<span class="fill-line" style="width: ${n}ch"><span class="sr-only">blank</span></span>`,
    )
    .replace(/<span data-fill>/g, `<span class="fill-word${pictures?.open ? " open" : ""}">`)
    .replace(/<span data-blank="(\d+)"><\/span>/g, (_, n: string) => (pictures?.blank ?? blankSlot)(Number(n)));
}
