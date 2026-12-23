// Unit videos (docs/unit-videos-design.md): pure rules shared by the teacher's
// builder, the student's player and the tests. No server or browser APIs, so
// it's safe to import anywhere (unit tests: lib/test/videos.test.ts).

/** "needed": a lesson whose video is still to come (from a Canvas Studio import). It has no link and can't be assigned. */
export type VideoSource = "youtube" | "vimeo" | "file" | "drive" | "needed";

/** A link STEMwise can play, rebuilt in one standard form. */
export type VideoLink = { source: VideoSource; url: string; providerId: string | null };

export type SkipMode = "watched" | "free";

export const SPEEDS = [1, 1.25, 1.5, 1.75, 2] as const;

/** The design's defaults (Settings tab). */
export const VIDEO_DEFAULTS = { skipMode: "watched" as SkipMode, maxSpeed: 2, captionsOn: true };

export const LINK_HELP =
  "STEMwise can play YouTube and Vimeo links, Google Drive links, and links that end in .mp4 or .webm. Try another link.";

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/** Reads a pasted link. Errors are plain sentences for the teacher. */
export function parseVideoLink(input: string): { ok: true; link: VideoLink } | { ok: false; error: string } {
  const text = input.trim();
  if (text === "") return { ok: false, error: "Paste a link to a video." };
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return { ok: false, error: "That doesn't look like a link. Copy the video's address from your browser and paste it here." };
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);

  if (host === "youtube.com" || host === "youtube-nocookie.com" || host === "youtu.be") {
    let id: string | null = null;
    if (host === "youtu.be") id = parts[0] ?? null;
    else if (parts[0] === "watch") id = url.searchParams.get("v");
    else if (["embed", "shorts", "live", "v"].includes(parts[0] ?? "")) id = parts[1] ?? null;
    if (!id || !YT_ID.test(id)) {
      return { ok: false, error: "That YouTube link doesn't point to one video. Open the video and copy its address." };
    }
    return { ok: true, link: { source: "youtube", url: `https://www.youtube.com/watch?v=${id}`, providerId: id } };
  }

  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const at = parts.findIndex((p) => /^\d{1,12}$/.test(p));
    if (at < 0) return { ok: false, error: "That Vimeo link doesn't point to one video. Open the video and copy its address." };
    const id = parts[at];
    const hash = url.searchParams.get("h") ?? (parts[at + 1] && /^[0-9A-Za-z]{4,40}$/.test(parts[at + 1]) ? parts[at + 1] : null);
    const safeHash = hash && /^[0-9A-Za-z]{4,40}$/.test(hash) ? hash : null;
    return {
      ok: true,
      link: { source: "vimeo", url: `https://vimeo.com/${id}${safeHash ? `/${safeHash}` : ""}`, providerId: safeHash ? `${id}:${safeHash}` : id },
    };
  }

  if (host === "drive.google.com" || host === "docs.google.com") {
    const at = parts.indexOf("d");
    const id = at >= 0 ? parts[at + 1] : url.searchParams.get("id");
    if (!id || !/^[A-Za-z0-9_-]{10,100}$/.test(id)) {
      return { ok: false, error: "That Google Drive link doesn't point to one file. In Drive, use Share › Copy link." };
    }
    return { ok: true, link: { source: "drive", url: `https://drive.google.com/file/d/${id}/preview`, providerId: id } };
  }

  if (/\.(mp4|webm)$/i.test(url.pathname)) {
    if (url.protocol !== "https:") {
      return { ok: false, error: "That link isn't secure (it starts with http://). Use a link that starts with https://." };
    }
    if (url.username || url.password || (url.port !== "" && url.port !== "443")) {
      return { ok: false, error: LINK_HELP };
    }
    url.hash = "";
    const href = url.toString();
    if (href.length > 2000 || /\s/.test(href)) return { ok: false, error: LINK_HELP };
    return { ok: true, link: { source: "file", url: href, providerId: null } };
  }

  return { ok: false, error: LINK_HELP };
}

/** "Video file", "YouTube", … for the builder. */
export const SOURCE_LABELS: Record<VideoSource, string> = {
  youtube: "YouTube",
  vimeo: "Vimeo",
  file: "Video file",
  drive: "Google Drive",
  needed: "Needs its video",
};

/** A file's name without its extension, as a starting title: "Graphing motion". */
export function titleFromFile(url: string): string {
  try {
    const name = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
    const base = name.replace(/\.(mp4|webm)$/i, "").replace(/[-_]+/g, " ").trim();
    return base.slice(0, 200);
  } catch {
    return "";
  }
}

/** 245 → "4:05", 3723 → "1:02:03". */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** "4:05", "1:02:03", "245" or "" → seconds, or null when it can't be read ("" → null too). */
export function parseTime(text: string): number | null {
  const t = text.trim();
  if (t === "") return null;
  if (/^\d+$/.test(t)) return Number(t);
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) return null;
  const [, h, min, sec] = m;
  if (Number(sec) > 59 || (h !== undefined && Number(min) > 59)) return null;
  return Number(h ?? 0) * 3600 + Number(min) * 60 + Number(sec);
}

/** "12 min", "45 sec", or null when the length isn't known. */
export function lengthLabel(seconds: number | null): string | null {
  if (seconds === null || seconds <= 0) return null;
  if (seconds < 60) return `${Math.round(seconds)} sec`;
  return `${Math.round(seconds / 60)} min`;
}

/** The part students watch: from the trim's start to its end (or the video's). */
export function playRange(v: { durationSeconds: number | null; startSeconds: number | null; endSeconds: number | null }): {
  start: number;
  end: number | null;
} {
  return { start: v.startSeconds ?? 0, end: v.endSeconds ?? v.durationSeconds };
}

/** How long the student will watch, given the trim. */
export function watchLength(v: { durationSeconds: number | null; startSeconds: number | null; endSeconds: number | null }): number | null {
  const { start, end } = playRange(v);
  return end === null ? null : Math.max(0, end - start);
}

/** Problems with a trim, as a plain sentence, or null when it's fine. */
export function trimProblem(start: number | null, end: number | null, duration: number | null): string | null {
  if (start !== null && start < 0) return "The start can't be before the video begins.";
  if (end !== null && start !== null && end <= start) return "The end has to come after the start.";
  if (duration !== null && start !== null && start >= duration) return `The start has to be before the end of the video (${formatTime(duration)}).`;
  if (duration !== null && end !== null && end > duration) return `The video is only ${formatTime(duration)} long.`;
  return null;
}

// ---------------------------------------------------------------------------
// Watching: what was watched, how far, and where a student may skip to.

export type Segment = [number, number];

/**
 * The furthest point reached by watching, as the server works it out
 * (save_video_progress): it grows through watched parts that start at or
 * before it (2 s slack), in any order; with free skipping, any part counts.
 */
export function furthestAfter(furthest: number, segments: Segment[], mode: SkipMode): number {
  let f = furthest;
  let changed = true;
  while (changed) {
    changed = false;
    for (const [from, to] of segments) {
      if ((mode === "free" || from <= f + 2) && to > f) {
        f = to;
        changed = true;
      }
    }
  }
  return f;
}

/** Where a seek may go. With "watched", never past the furthest point (1 s slack). */
export function clampSeek(target: number, furthest: number, mode: SkipMode, range: { start: number; end: number | null }): {
  to: number;
  blocked: boolean;
} {
  const lo = range.start;
  const hi = range.end ?? Number.POSITIVE_INFINITY;
  const wanted = Math.min(Math.max(target, lo), hi);
  if (mode === "free" || wanted <= furthest + 1) return { to: wanted, blocked: false };
  return { to: Math.max(lo, furthest), blocked: true };
}

/**
 * Turns the player's clock into watched parts. Call tick() every half second
 * or so with the current time; a jump (seek) ends a part and starts a new one.
 * take() hands over what's been watched since the last take.
 */
export class WatchTracker {
  private from: number | null = null;
  private last: number | null = null;
  private done: Segment[] = [];

  /** `maxStep`: the most the clock can move between ticks by playing (seconds). */
  tick(time: number, playing: boolean, maxStep: number) {
    if (!playing) {
      this.close();
      this.last = time;
      return;
    }
    if (this.from === null || this.last === null || time < this.last - 0.25 || time - this.last > maxStep) {
      this.close();
      this.from = time;
    }
    this.last = time;
  }

  /** The parts watched since the last take; a part still playing continues from where it was cut. */
  take(): Segment[] {
    const out = [...this.done];
    this.done = [];
    if (this.from !== null && this.last !== null && this.last > this.from) {
      out.push([round2(this.from), round2(this.last)]);
      this.from = this.last;
    }
    return out;
  }

  private close() {
    if (this.from !== null && this.last !== null && this.last > this.from) {
      this.done.push([round2(this.from), round2(this.last)]);
    }
    this.from = null;
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The student's button: "Start watching" or "Keep watching from 4:05". */
export function watchButtonLabel(status: "not_started" | "in_progress" | "watched", position: number, start: number): string {
  if (status === "watched") return "Watch again";
  if (status === "in_progress" && position > start + 1) return `Keep watching from ${formatTime(position)}`;
  return "Start watching";
}

/** The student's status word. */
export const VIDEO_STATUS_LABELS = { not_started: "Not started", in_progress: "Watching", watched: "Watched" } as const;

/** "Watched to 4:05 of 12:00" for the teacher's table, or "—" before they start. */
export function watchedSoFar(furthest: number | null, range: { start: number; end: number | null }): string {
  if (furthest === null) return "—";
  const shown = Math.max(0, furthest - range.start);
  if (range.end === null) return `Watched ${formatTime(shown)}`;
  return `${formatTime(shown)} of ${formatTime(range.end - range.start)}`;
}

// ---------------------------------------------------------------------------
// The teacher's page

export const VIDEO_TABS = ["video", "settings", "periods", "results"] as const;
export type VideoTab = (typeof VIDEO_TABS)[number];

export function parseVideoTab(value: unknown, assigned: boolean): VideoTab {
  return typeof value === "string" && (VIDEO_TABS as readonly string[]).includes(value)
    ? (value as VideoTab)
    : assigned
      ? "periods"
      : "video";
}

export const VIDEO_TAB_LABELS: Record<VideoTab, string> = {
  video: "Video & questions",
  settings: "Settings",
  periods: "Periods & dates",
  results: "Results",
};

export type VideoSettingKey =
  | "skipMode"
  | "maxSpeed"
  | "captionsOn"
  | "triesPerQuestion"
  | "laterTryCredit"
  | "showAnswerAfter"
  | "rewatchWithAnswers";

/** Settings that differ from the design's defaults (the try settings only when given). */
export function videoSettingsNotDefault(v: {
  skipMode: SkipMode;
  maxSpeed: number;
  captionsOn: boolean;
  triesPerQuestion?: number | null;
  laterTryCredit?: string;
  showAnswerAfter?: boolean;
  rewatchWithAnswers?: boolean;
}): Set<VideoSettingKey> {
  const out = new Set<VideoSettingKey>();
  if (v.skipMode !== VIDEO_DEFAULTS.skipMode) out.add("skipMode");
  if (v.maxSpeed !== VIDEO_DEFAULTS.maxSpeed) out.add("maxSpeed");
  if (v.captionsOn !== VIDEO_DEFAULTS.captionsOn) out.add("captionsOn");
  if (v.triesPerQuestion !== undefined && v.triesPerQuestion !== 2) out.add("triesPerQuestion");
  if (v.laterTryCredit !== undefined && v.laterTryCredit !== "full") out.add("laterTryCredit");
  if (v.showAnswerAfter !== undefined && v.showAnswerAfter !== true) out.add("showAnswerAfter");
  if (v.rewatchWithAnswers !== undefined && v.rewatchWithAnswers !== true) out.add("rewatchWithAnswers");
  return out;
}

/** The Settings tab's status line: "Not graded · skip only to watched parts · up to 2×" ("Counts toward the grade · …" once it has a graded question). */
export function videoSettingsSummary(v: { skipMode: SkipMode; maxSpeed: number; graded?: boolean }): string {
  return [
    v.graded ? "Counts toward the grade" : "Not graded",
    v.skipMode === "watched" ? "skip only to watched parts" : "skip freely",
    `up to ${v.maxSpeed}×`,
  ].join(" · ");
}

/** "Draft" or "Assigned · 2 periods". */
export const videoStatusTag = (assigned: number) =>
  assigned === 0 ? "Draft" : `Assigned · ${assigned} ${assigned === 1 ? "period" : "periods"}`;
