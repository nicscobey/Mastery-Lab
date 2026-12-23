// Canvas Studio videos (docs/canvas-course-import-plan.md §6). The export has
// only their addresses: not the video, its captions or the questions inside
// it. So each one becomes a STEMwise video lesson that still needs its video,
// and nothing here is ever shown to students as a link.

import { attribute, decodeEntities } from "./html-text";

const STUDIO = /(^|\.)instructuremedia\.com$/i;

export type StudioVideo = {
  /** Studio's id for it: the same video on two pages is one lesson. */
  key: string;
  /** It launches as a quiz: questions inside the video. */
  quiz: boolean;
};

function urlOf(text: string): URL | null {
  try {
    // Canvas's own launch address has no host in an export.
    return new URL(text.replace(/^\$[A-Z_]+\$/, "https://canvas.invalid").replace(/^\/(?!\/)/, "https://canvas.invalid/"));
  } catch {
    return null;
  }
}

/** Whether an address is on Canvas Studio's own site. */
export const isStudioHost = (host: string) => STUDIO.test(host);

/** The Studio video an address plays: Studio's own, or Canvas's launch address around it. */
export function studioVideo(address: string): StudioVideo | null {
  let url = urlOf(address.trim());
  if (!url) return null;
  if (!isStudioHost(url.hostname)) {
    const inner = /external_tools/.test(url.pathname) ? url.searchParams.get("url") : null;
    url = inner ? urlOf(inner) : null;
    if (!url || !isStudioHost(url.hostname)) return null;
  }
  const key = url.searchParams.get("custom_arc_media_id") ?? url.searchParams.get("custom_arc_embedding_id") ?? /\/embed\/([^/]+)/.exec(url.pathname)?.[1] ?? "";
  if (!/^[A-Za-z0-9_-]{4,80}$/.test(key)) return null;
  return { key, quiz: /quiz/.test(url.searchParams.get("custom_arc_launch_type") ?? "") };
}

/** An import item's id for a video that sits in a page. */
export const studioSource = (key: string) => `studio:${key}`;

const player = (key: string) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);

/**
 * The Studio videos in a page, each once, in order, with the title Studio gave
 * them. Teachers often add "or click here" with the video's own address: that
 * has a different id, so with a player on the page such links aren't counted
 * as more videos.
 */
export function studioVideosIn(html: string): (StudioVideo & { title: string })[] {
  const found = new Map<string, StudioVideo & { title: string }>();
  const add = (address: string, title: string) => {
    const v = studioVideo(address);
    if (v && !found.has(v.key)) found.set(v.key, { ...v, title: title.replace(/\s+/g, " ").trim() });
  };
  for (const m of html.matchAll(/<iframe\b([^>]*)>/gi)) add(attribute(m[1], "src") ?? "", attribute(m[1], "title") ?? "");
  const framed = found.size > 0;
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const href = attribute(m[1], "href") ?? "";
    if (framed && !player(studioVideo(href)?.key ?? "")) continue;
    // A link's words are often "click here": the page names it instead.
    const words = decodeEntities(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    add(href, /\b(here|link|watch|video)\b/i.test(words) || words.length < 4 ? "" : words);
  }
  return [...found.values()];
}

/** What to call the lesson: Studio's title, else the page's. */
export function studioTitle(video: { title: string }, page: string, at: number, of: number): string {
  const own = video.title.replace(/\.(mp4|mov|m4v|webm|avi|wmv)$/i, "").trim();
  if (own && !/^(canvas )?studio( video)?$|^(embedded )?(video|content|media)$|^untitled/i.test(own)) return own.slice(0, 200);
  return (of > 1 ? `${page.slice(0, 180)}, video ${at + 1}` : page).slice(0, 200);
}

/** Rich text as a video's note to students: plain lines, with a web link's address after its words. */
export function noteWords(html: string): string {
  return decodeEntities(
    html
      .replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (_m, attrs: string, inner: string) => {
        const href = attribute(attrs, "href") ?? "";
        const words = inner.replace(/<[^>]+>/g, "").trim();
        return /^https?:\/\//i.test(href) && !words.includes(href) ? `${words}: ${href.replace(/&/g, "&amp;")}` : words;
      })
      .replace(/<li\b[^>]*>/gi, "\n- ")
      .replace(/<br\s*\/?>|<\/(p|h[1-6]|ul|ol|div|tr)>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}(?=- )/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 5000);
}
