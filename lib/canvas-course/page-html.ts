// A Canvas page's HTML → STEMwise rich text at the Full level (R5,
// docs/resources-design.md §6 "Converting what's in a page"). Pure: the
// files and items it points at come from the caller.
//
//   $IMS-CC-FILEBASE$ pictures and file links → the uploaded STEMwise copy
//   $WIKI_REFERENCE$ / $CANVAS_OBJECT_REFERENCE$ links → the item made from it
//   anything else pointing into Canvas → its words only, never a link
//   iframes → an allowlisted embed, else a link; Canvas video → "Video needed"
//   Canvas Studio's videos → a link to the video lesson made for each
//   equation pictures and MathML → math
//
// The result always goes through the editor's own sanitizer, so nothing
// Canvas wrote can run, load or style anything the editor can't.

import { readEmbed } from "@/lib/embeds";
import { sanitizeRich } from "@/lib/rich-text-levels";
import { attribute, decodeEntities, equationOf } from "./html-text";
import type { Note } from "./plan";
import { isStudioHost, studioVideo, studioVideosIn } from "./studio";

/** A file uploaded during review, as saved on the import. */
export type ImportedFile = { id: string; name: string; bytes: number; mime: string; width: number | null; height: number | null };

export type PageContext = {
  /** The uploaded copy of an export file ("web_resources/…"), or null if it isn't there. */
  file(path: string): ImportedFile | null;
  /** A STEMwise item made from a Canvas page (by its address name), assignment or quiz (by id), as [kind, id], or null. */
  item(kind: "page" | "assignment" | "quiz", ref: string): [string, string] | null;
  /** The video lesson made for a Studio video, as [kind, id], or null. */
  lesson?(key: string): [string, string] | null;
  /** The course's Canvas address host ("school.instructure.com"), to strip links to it. */
  canvasHost: string | null;
};

export type ConvertedPage = { html: string; notes: Note[]; files: string[] };

const BLOCK_TOKEN = (n: number) => `[[stemwise-block-${n}]]`;
const TOKEN_RE = /\[\[stemwise-block-(\d+)\]\]/g;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** "$IMS-CC-FILEBASE$/Images/a%20b.png?canvas_download=1" → "web_resources/Images/a b.png". */
export function exportPath(ref: string): string | null {
  const m = /^\$IMS-CC-FILEBASE\$\/([^?#]+)/.exec(ref.trim());
  if (!m) return null;
  let path = m[1];
  try {
    path = decodeURIComponent(path);
  } catch {
    // As written.
  }
  return `web_resources/${path.replace(/^\/+/, "")}`;
}

/** Every export file a page uses (pictures, links, media), each once. */
export function filesUsedBy(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/(?:src|href|data)\s*=\s*["']([^"']*\$IMS-CC-FILEBASE\$[^"']*)["']/gi)) {
    const p = exportPath(decodeEntities(m[1]));
    if (p) out.add(p);
  }
  return [...out];
}

const isCanvasHost = (host: string, ctx: PageContext) => /(^|\.)instructure\.com$/i.test(host) || isStudioHost(host) || (ctx.canvasHost !== null && host.toLowerCase() === ctx.canvasHost);

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

const pictureSize = (width: number | null) => (width !== null && width <= 300 ? "small" : width !== null && width <= 640 ? "medium" : "full");

export function convertCanvasPage(raw: string, ctx: PageContext): ConvertedPage {
  const notes: Note[] = [];
  const count = new Map<string, number>();
  const bump = (code: string, n = 1) => count.set(code, (count.get(code) ?? 0) + n);
  const videoTitles: string[] = [];
  const blocks: string[] = [];
  const used = new Set<string>();
  const block = (html: string) => {
    blocks.push(html);
    return BLOCK_TOKEN(blocks.length - 1);
  };
  const fileCard = (f: ImportedFile) => `<div data-file="${f.id}" data-name="${esc(f.name)}" data-bytes="${f.bytes}" data-mime="${esc(f.mime)}"></div>`;
  const videoNeeded = (title: string) => {
    const name = title.trim() || "a Canvas video";
    videoTitles.push(name);
    bump("video-needed");
    return block(`<div class="box box-warning"><p><strong>Video needed:</strong> ${esc(name)}. Canvas doesn't include it in the export: add it to this page.</p></div>`);
  };

  let html = raw;

  // Scripts, styles and comments: never kept (the sanitizer drops them too; this keeps their text out of the steps below).
  html = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "");

  // MathML → math: the TeX Canvas keeps beside it, else its plain text.
  html = html.replace(/<math\b[\s\S]*?<\/math\s*>/gi, (m) => {
    const tex = /<annotation[^>]*encoding=["']application\/x-tex["'][^>]*>([\s\S]*?)<\/annotation>/i.exec(m)?.[1];
    if (tex && decodeEntities(tex).trim()) return `<span data-math="${esc(decodeEntities(tex).trim())}"></span>`;
    return esc(decodeEntities(m.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim());
  });

  // Studio videos: a link to the lesson made for each.
  const lessonOf = (address: string) => {
    const v = studioVideo(address);
    return v ? (ctx.lesson?.(v.key) ?? null) : null;
  };
  const studio = studioVideosIn(html);
  const only = studio.length === 1 ? (ctx.lesson?.(studio[0].key) ?? null) : null;

  // Iframes: an allowlisted site's embed; Canvas's own players need the video added; anything else, a link.
  html = html.replace(/<iframe\b([^>]*)>(?:[\s\S]*?<\/iframe\s*>)?/gi, (_m, attrs: string) => {
    const src = (attribute(attrs, "src") ?? "").trim();
    const title = (attribute(attrs, "title") ?? "").trim();
    const host = hostOf(src);
    const lesson = lessonOf(src);
    if (lesson) return block(`<p>Video: <a data-item="${lesson[0]}:${lesson[1]}" href="/go/${lesson[0]}/${lesson[1]}">${esc(title || "Watch the video")}</a></p>`);
    if (!src || src.startsWith("/") || src.startsWith("$") || (host && isCanvasHost(host, ctx)) || /media_objects|external_tools|lti/i.test(src)) {
      return videoNeeded(title);
    }
    const read = readEmbed(src);
    if (read.kind === "embed") {
      const e = { ...read.embed, title: read.embed.title || title };
      return block(
        `<div data-embed="${e.provider}" data-id="${esc(e.id)}"${e.title ? ` data-title="${esc(e.title)}"` : ""} data-aspect="${e.aspect}"${
          e.start !== null ? ` data-start="${e.start}"` : ""
        }${e.end !== null ? ` data-end="${e.end}"` : ""}></div>`,
      );
    }
    bump("embeds-as-links");
    if (read.kind === "link") return block(`<p><a href="${esc(read.url)}">${esc(title || read.host)}</a></p>`);
    return "";
  });

  // Video and audio files in the export: their stored copy, as a file card.
  html = html.replace(/<(video|audio)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi, (_m, _tag: string, attrs: string, inner: string) => {
    const src = attribute(attrs, "src") ?? attribute(/<source\b([^>]*)>/i.exec(inner)?.[1] ?? "", "src") ?? "";
    const path = exportPath(src);
    const f = path ? ctx.file(path) : null;
    if (f && path) {
      used.add(path);
      return block(fileCard(f));
    }
    return videoNeeded(attribute(attrs, "title") ?? "");
  });

  // Pictures: equations become math; export pictures their stored copy; Canvas-hosted ones can't come.
  html = html.replace(/<img\b([^>]*)>/gi, (_m, attrs: string) => {
    const tex = equationOf(attrs);
    if (tex !== null) return tex ? `<span data-math="${esc(tex)}"></span>` : "";
    const src = (attribute(attrs, "src") ?? "").trim();
    const alt = (attribute(attrs, "alt") ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
    const path = exportPath(src);
    if (path) {
      const f = ctx.file(path);
      if (!f) {
        bump("files-missing");
        return alt ? `[Picture: ${esc(alt)}]` : "";
      }
      used.add(path);
      const width = Number(attribute(attrs, "width")) || f.width;
      return block(
        `<div data-file-picture="${f.id}" data-alt="${esc(alt)}" data-caption="" data-size="${pictureSize(width ?? null)}"${
          f.width && f.height ? ` data-width="${f.width}" data-height="${f.height}"` : ""
        }></div>`,
      );
    }
    const host = /^https?:\/\//i.test(src) ? hostOf(src) : null;
    if (!host || isCanvasHost(host, ctx)) {
      bump("files-missing");
      return alt ? `[Picture: ${esc(alt)}]` : "";
    }
    // A picture on another site stays linked, as the editor allows.
    return `<img src="${esc(src)}" alt="${esc(alt)}">`;
  });

  // Links.
  html = html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (whole, attrs: string, inner: string) => {
    const href = (attribute(attrs, "href") ?? "").trim();
    const cls = attribute(attrs, "class") ?? "";
    if (/instructure_inline_media_comment|instructure_video_link|instructure_audio_link/.test(cls)) {
      const path = exportPath(href);
      const f = path ? ctx.file(path) : null;
      if (f && path) {
        used.add(path);
        return block(fileCard(f));
      }
      return videoNeeded(decodeEntities(inner.replace(/<[^>]+>/g, "")).trim());
    }
    const filePath = exportPath(href);
    // A "Files" resource's list (made by the plan): only the cards.
    if (filePath && attribute(attrs, "data-stemwise-card") !== null) {
      const f = ctx.file(filePath);
      if (!f) {
        bump("files-missing");
        return "";
      }
      used.add(filePath);
      return block(fileCard(f));
    }
    if (filePath) {
      const f = ctx.file(filePath);
      if (!f) {
        bump("files-missing");
        return inner;
      }
      used.add(filePath);
      // The words stay where they were; the file's card goes after the paragraph.
      return `${inner}${block(fileCard(f))}`;
    }
    const wiki = /^\$WIKI_REFERENCE\$\/pages\/([^?#]+)/.exec(href);
    const object = /^\$CANVAS_OBJECT_REFERENCE\$\/(assignments|quizzes)\/([^?#/]+)/.exec(href);
    if (wiki || object) {
      let ref = wiki ? wiki[1] : object![2];
      try {
        ref = decodeURIComponent(ref);
      } catch {
        // As written.
      }
      const target = ctx.item(wiki ? "page" : object![1] === "assignments" ? "assignment" : "quiz", ref);
      if (target) return `<a data-item="${target[0]}:${target[1]}" href="/go/${target[0]}/${target[1]}">${inner}</a>`;
      bump("links-to-missing");
      return inner;
    }
    // A Studio video's own address, or "or click here" beside its player.
    const lesson = lessonOf(href) ?? (studioVideo(href) ? only : null);
    if (lesson) return `<a data-item="${lesson[0]}:${lesson[1]}" href="/go/${lesson[0]}/${lesson[1]}">${inner}</a>`;
    if (href.startsWith("$") || href.startsWith("/")) {
      bump("canvas-links-removed");
      return inner;
    }
    const host = /^https?:\/\//i.test(href) ? hostOf(href) : null;
    if (host && isCanvasHost(host, ctx)) {
      bump("canvas-links-removed");
      return inner;
    }
    return whole;
  });

  // Anything still pointing into Canvas (a stray src or href): its words only.
  html = html.replace(/\s(?:href|src)\s*=\s*["'](?:\$[A-Z_-]+\$|https?:\/\/[^"']*instructure(?:media)?\.com)[^"']*["']/gi, "");

  // Clean to the Full level, then put each block (picture, file, embed, box)
  // after the paragraph it sat in, and clean again.
  let clean = sanitizeRich(html, "full");
  clean = clean.replace(/<(p|h[1-6])((?:\s[^>]*)?)>([\s\S]*?)<\/\1>/g, (whole, tag: string, attrs: string, inner: string) => {
    if (!TOKEN_RE.test(inner)) return whole;
    TOKEN_RE.lastIndex = 0;
    const words = inner.replace(TOKEN_RE, "");
    const after = [...inner.matchAll(TOKEN_RE)].map((m) => blocks[Number(m[1])] ?? "").join("");
    const kept = words.replace(/<[^>]+>|&nbsp;|\s/g, "") ? `<${tag}${attrs}>${words}</${tag}>` : "";
    return kept + after;
  });
  // In a list item (inline words only): after the whole list.
  clean = clean.replace(/<(ul|ol)\b[^>]*>[\s\S]*?<\/\1>/g, (list) => {
    const inside = [...list.matchAll(TOKEN_RE)].map((m) => blocks[Number(m[1])] ?? "");
    return inside.length ? list.replace(TOKEN_RE, "") + inside.join("") : list;
  });
  clean = clean.replace(TOKEN_RE, (_m, n: string) => blocks[Number(n)] ?? "");
  clean = sanitizeRich(clean, "full");
  // Nothing is dropped: a block the cleaning couldn't keep where it was goes at the end.
  const wanted = new Map<string, number>();
  for (const b of blocks) {
    const key = b.slice(0, 80);
    wanted.set(key, (wanted.get(key) ?? 0) + 1);
  }
  for (const [key, n] of wanted) {
    const have = clean.split(key).length - 1;
    for (let i = have; i < n; i += 1) clean += sanitizeRich(blocks.find((b) => b.startsWith(key)) ?? "", "full");
  }

  for (const [code, n] of count) notes.push({ code, count: n });
  if (videoTitles.length) {
    const v = notes.find((n) => n.code === "video-needed")!;
    v.text = videoTitles.slice(0, 20).join(" · ").slice(0, 300);
  }
  return { html: clean, notes, files: [...used] };
}
