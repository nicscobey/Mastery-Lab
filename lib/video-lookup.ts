// What STEMwise can learn about a pasted video link without a paid key
// (docs/unit-videos-design.md, "Add to unit"): YouTube's and Vimeo's oEmbed
// give the title and thumbnail (Vimeo also the length; YouTube's comes from
// the player later), and say when the owner turned embedding off. Files and
// Drive links aren't fetched. The fetch is passed in so tests can fake it.

import { titleFromFile, type VideoLink } from "@/lib/videos";

export type FetchText = (url: string) => Promise<{ ok: true; status: number; text: string } | { ok: false; reason: string }>;

export type VideoLookup =
  | {
      ok: true;
      link: VideoLink;
      title: string;
      thumbnailUrl: string | null;
      durationSeconds: number | null;
      /** True once a provider confirmed it can play inside STEMwise. */
      embeddable: boolean;
      /** A note for the teacher when something couldn't be checked or works differently. */
      note: string | null;
    }
  | { ok: false; error: string };

export const EMBEDDING_OFF =
  "This video can't be played inside STEMwise (the owner turned off embedding). Try another link.";
export const NOT_FOUND =
  "We couldn't find that video. Check the link, and make sure the video is public or unlisted (not private).";
export const NOT_CHECKED =
  "We couldn't check this video just now. You can still add it; open it afterwards to make sure it plays.";
export const DRIVE_NOTE =
  "Google Drive videos play without questions, and STEMwise can't save students' place in them. Make sure the file is shared with \"Anyone with the link\".";
export const FILE_NOTE = "Make sure the file can be opened by anyone with the link.";

const httpsOrNull = (u: unknown): string | null =>
  typeof u === "string" && /^https:\/\/[^\s]+$/.test(u) && u.length <= 2000 ? u : null;

const cleanTitle = (t: unknown) => (typeof t === "string" ? t.replace(/\s+/g, " ").trim().slice(0, 200) : "");

export async function lookupVideo(link: VideoLink, fetchText: FetchText): Promise<VideoLookup> {
  if (link.source === "file") {
    return { ok: true, link, title: titleFromFile(link.url), thumbnailUrl: null, durationSeconds: null, embeddable: false, note: FILE_NOTE };
  }
  if (link.source === "drive") {
    return { ok: true, link, title: "", thumbnailUrl: null, durationSeconds: null, embeddable: false, note: DRIVE_NOTE };
  }

  const endpoint =
    link.source === "youtube"
      ? `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link.url)}`
      : `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(link.url)}`;
  const res = await fetchText(endpoint);
  if (!res.ok) {
    return { ok: true, link, title: "", thumbnailUrl: null, durationSeconds: null, embeddable: false, note: NOT_CHECKED };
  }
  // YouTube: 401/403 when embedding is off; 400/404 when there's no such public video.
  // Vimeo: 403 when it can't be embedded here; 404 when private or missing.
  if (res.status === 401 || res.status === 403) return { ok: false, error: EMBEDDING_OFF };
  if (res.status === 400 || res.status === 404) return { ok: false, error: NOT_FOUND };
  if (res.status < 200 || res.status >= 300) {
    return { ok: true, link, title: "", thumbnailUrl: null, durationSeconds: null, embeddable: false, note: NOT_CHECKED };
  }
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(res.text) as Record<string, unknown>;
  } catch {
    return { ok: true, link, title: "", thumbnailUrl: null, durationSeconds: null, embeddable: false, note: NOT_CHECKED };
  }
  const duration = typeof data.duration === "number" && data.duration >= 1 && data.duration <= 86400 ? Math.round(data.duration) : null;
  return {
    ok: true,
    link,
    title: cleanTitle(data.title),
    thumbnailUrl: httpsOrNull(data.thumbnail_url),
    durationSeconds: duration,
    embeddable: true,
    note: null,
  };
}
