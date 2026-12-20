// Showing rich text (docs/resources-design.md §1, §2): sanitize for the level,
// then draw what's stored as data. An embed node becomes a sandboxed frame
// STEMwise builds from the provider's template, with "Can't see it? Open it
// in a new tab" under it; a math node becomes the math renderer's output
// (KaTeX in the page; its LaTeX as text where there's no renderer).
//
// Pure: no server or browser APIs (unit tests: lib/test/rich-render.test.ts).

import { embedPageUrl, embedSandbox, embedSrc, PROVIDER_LABELS, type Aspect, type Embed } from "@/lib/embeds";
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

/** Question pictures (design §1a): signed links made on the server, by picture id. */
export type PictureOptions = {
  pictures?: PictureMap;
  print?: boolean;
  label?: string;
  /** How a blank (K3) is drawn, by its number; a line to write on otherwise. */
  blank?: (n: number) => string;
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
  const box = `aspect-ratio: ${width} / ${height}; max-width: min(${o.print ? "50%" : "100%"}, ${width}px)`;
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

/** Sanitized HTML ready for the page: embeds as frames, math drawn, question pictures from their signed links. */
export function renderRich(html: string | null | undefined, level: RichLevel, math?: MathRenderer, pictures?: PictureOptions): string {
  const safe = sanitizeRich(html, level);
  if (!safe) return "";
  return safe
    .replace(/<div data-picture="([0-9a-f-]{36})"><\/div>/g, (_, id: string) => drawPicture(id, pictures ?? {}))
    .replace(/<div (data-embed="[^"]*"[^>]*)><\/div>/g, (_, attrs: string) => {
      const e = embedOf(attrs);
      return e ? drawEmbed(e) : "";
    })
    .replace(/<div data-math-block="([^"]*)"><\/div>/g, (_, tex: string) => drawMath(unescape(tex), true, math))
    .replace(/<span data-math="([^"]*)"><\/span>/g, (_, tex: string) => drawMath(unescape(tex), false, math))
    .replace(/<span data-blank="(\d+)"><\/span>/g, (_, n: string) => (pictures?.blank ?? blankSlot)(Number(n)));
}
