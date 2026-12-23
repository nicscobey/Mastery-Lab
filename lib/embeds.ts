// Embeds (docs/resources-design.md §2): allowlisted, stored as data, never
// raw HTML. A teacher pastes a link or a site's embed code; readEmbed() finds
// which provider it is and keeps only checked pieces (an id, a start time).
// STEMwise builds the frame itself from the provider's template
// (embedSrc), so nothing a teacher pasted ever becomes an iframe address.
// Anything else becomes a link card ("Opens in a new tab: example.com").
//
// Pure: no server or browser APIs (unit tests: lib/test/embeds.test.ts).
// Adding a provider is a code change with review, never a setting.

export type EmbedProvider =
  | "youtube"
  | "vimeo"
  | "loom"
  | "drive"
  | "docs"
  | "slides"
  | "sheets"
  | "forms"
  | "drawings"
  | "office"
  | "phet"
  | "desmos"
  | "geogebra"
  | "pbs"
  | "padlet"
  | "canva"
  | "quizlet";

export type Aspect = "16:9" | "4:3" | "1:1" | "3:4" | "doc";

/** An embed as stored: the provider and its checked id (pieces joined by ":"), never a URL. */
export type Embed = {
  provider: EmbedProvider;
  id: string;
  title: string;
  aspect: Aspect;
  /** Seconds, videos only. */
  start: number | null;
  end: number | null;
};

export type EmbedReading = { kind: "embed"; embed: Embed } | { kind: "link"; url: string; host: string } | { kind: "none"; error: string };

export const PROVIDER_LABELS: Record<EmbedProvider, string> = {
  youtube: "YouTube",
  vimeo: "Vimeo",
  loom: "Loom",
  drive: "Google Drive",
  docs: "Google Docs",
  slides: "Google Slides",
  sheets: "Google Sheets",
  forms: "Google Forms",
  drawings: "Google Drawings",
  office: "Microsoft Office",
  phet: "PhET",
  desmos: "Desmos",
  geogebra: "GeoGebra",
  pbs: "PBS LearningMedia",
  padlet: "Padlet",
  canva: "Canva",
  quizlet: "Quizlet",
};

/** Every host a frame can come from: the list a content-security policy's frame-src needs. */
export const EMBED_FRAME_HOSTS = [
  "https://www.youtube-nocookie.com",
  "https://player.vimeo.com",
  "https://www.loom.com",
  "https://drive.google.com",
  "https://docs.google.com",
  "https://onedrive.live.com",
  "https://view.officeapps.live.com",
  "https://phet.colorado.edu",
  "https://www.desmos.com",
  "https://www.geogebra.org",
  "https://www.pbslearningmedia.org",
  "https://padlet.com",
  "https://www.canva.com",
  "https://quizlet.com",
] as const;

const ASPECTS: Aspect[] = ["16:9", "4:3", "1:1", "3:4", "doc"];

/** One checked piece of an id: letters, digits, - and _ only, with a length range. */
const piece = (min: number, max: number) => new RegExp(`^[A-Za-z0-9_-]{${min},${max}}$`);
const GOOGLE_ID = piece(10, 120);
const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/** What each provider's id looks like, piece by piece (checked again whenever it's drawn). */
const ID_RULES: Record<EmbedProvider, RegExp> = {
  youtube: YT_ID,
  vimeo: /^\d{1,12}(:[0-9A-Za-z]{4,40})?$/,
  loom: /^[0-9a-f]{32}$/,
  drive: GOOGLE_ID,
  // "d:<id>" for a shared file, "e:<id>" for a published one.
  docs: /^[de]:[A-Za-z0-9_-]{10,120}$/,
  slides: /^[de]:[A-Za-z0-9_-]{10,120}$/,
  sheets: /^[de]:[A-Za-z0-9_-]{10,120}$/,
  forms: /^e:[A-Za-z0-9_-]{10,120}$/,
  drawings: /^[de]:[A-Za-z0-9_-]{10,120}$/,
  // OneDrive: "od:<resid>:<authkey>" (resid like ABC123!105); Office viewer: "ov:<https file address, encoded>".
  office: /^(od:[A-Za-z0-9]{1,40}![0-9]{1,12}(:[A-Za-z0-9_!-]{1,80})?|ov:[A-Za-z0-9%._~-]{1,1500})$/,
  phet: /^[a-z0-9]+(-[a-z0-9]+){0,8}$/,
  // "calculator:<id>", "geometry:<id>", "3d:<id>".
  desmos: /^(calculator|geometry|3d):[a-z0-9]{4,40}$/,
  geogebra: /^[A-Za-z0-9]{4,20}$/,
  // An interactive's "<name>", or "<name>:<language>" as in its own address.
  pbs: /^[a-z0-9_]+(-[a-z0-9_]+){0,12}(:[A-Za-z]{2,3})?$/,
  padlet: /^[a-z0-9]{8,40}$/,
  // "<design id>" or "<design id>:<share key>".
  canva: /^[A-Za-z0-9_-]{6,40}(:[A-Za-z0-9_-]{4,60})?$/,
  quizlet: /^\d{1,15}$/,
};

const VIDEO: EmbedProvider[] = ["youtube", "vimeo", "loom", "drive"];
/** What can sit in a question or a passage: videos, and activities that run on the page. The rest are pages to read elsewhere. */
export const QUESTION_EMBEDS: readonly EmbedProvider[] = [...VIDEO, "phet", "desmos", "geogebra", "pbs"];

function defaultAspect(p: EmbedProvider): Aspect {
  if (VIDEO.includes(p)) return "16:9";
  if (p === "docs" || p === "forms" || p === "sheets" || p === "padlet") return "doc";
  if (p === "slides" || p === "canva") return "16:9";
  return "4:3";
}

/** A time like "90", "1m30s", "1:30" or "90s" as seconds (null if none or unreadable). */
export function readSeconds(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const t = raw.trim();
  let s: number | null = null;
  if (/^\d{1,6}s?$/.test(t)) s = Number(t.replace("s", ""));
  else if (/^(\d{1,3}h)?(\d{1,3}m)?(\d{1,6}s)?$/.test(t) && t !== "") {
    const h = /(\d+)h/.exec(t)?.[1] ?? "0";
    const m = /(\d+)m/.exec(t)?.[1] ?? "0";
    const sec = /(\d+)s/.exec(t)?.[1] ?? "0";
    s = Number(h) * 3600 + Number(m) * 60 + Number(sec);
  } else if (/^\d{1,3}(:\d{1,2}){1,2}$/.test(t)) {
    s = t.split(":").reduce((a, b) => a * 60 + Number(b), 0);
  }
  return s !== null && Number.isFinite(s) && s >= 0 && s <= 86400 ? s : null;
}

/** The src="…" of a pasted <iframe>, or the text itself. */
function addressIn(text: string): string {
  const frame = /<iframe\b[^>]*?\ssrc\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(text);
  if (frame) return (frame[2] ?? frame[3] ?? frame[4] ?? "").replace(/&amp;/g, "&");
  return text;
}

/** A title a site's embed code gave (title="…"), cleaned. */
function titleIn(text: string): string {
  const t = /<iframe\b[^>]*?\stitle\s*=\s*("([^"]*)"|'([^']*)')/i.exec(text);
  return cleanTitle(t ? (t[2] ?? t[3] ?? "") : "");
}

export function cleanTitle(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

/** A web address we'd show as a link card: https or http, no user name or password, no odd ports. */
function cardUrl(url: URL): string | null {
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  const href = url.href;
  return href.length <= 2000 ? href : null;
}

const embed = (provider: EmbedProvider, id: string, title: string, start: number | null = null, end: number | null = null): EmbedReading =>
  ID_RULES[provider].test(id)
    ? { kind: "embed", embed: { provider, id, title, aspect: defaultAspect(provider), start, end: end !== null && start !== null && end <= start ? null : end } }
    : { kind: "none", error: `That ${PROVIDER_LABELS[provider]} link doesn't point to one thing to show. Open it and copy its address (or its embed code).` };

/**
 * Reads what a teacher pasted (a link, or a site's embed code). An allowlisted
 * site gives an embed; any other web address gives a link card; anything
 * else, a plain sentence saying what to do.
 */
export function readEmbed(input: string): EmbedReading {
  const text = (input ?? "").trim().slice(0, 5000);
  if (!text) return { kind: "none", error: "Paste a link, or the embed code a site gives you." };
  const title = titleIn(text);
  const address = addressIn(text).trim();
  const notALink: EmbedReading = { kind: "none", error: "That doesn't look like a link. Copy the page's address from your browser and paste it here." };
  // Browsers differ on odd addresses (Chrome takes "not a link" as a host), so
  // check the shape first: no spaces, and a real host name with a dot.
  if (/\s/.test(address)) return notALink;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(address) ? address : `https://${address}`);
  } catch {
    return notALink;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { kind: "none", error: "Only web addresses (starting with https://) can be added." };
  }
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+\.?$/i.test(url.hostname)) return notALink;
  // user@host tricks and odd ports never count as an allowlisted site.
  const plainHost = !url.username && !url.password && (url.port === "" || url.port === "443");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const bare = host.replace(/^(www|m)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  const q = url.searchParams;
  const asCard = (): EmbedReading => {
    const href = cardUrl(url);
    return href ? { kind: "link", url: href, host: bare } : { kind: "none", error: "That link can't be added. Use one that starts with https://." };
  };
  if (!plainHost) return asCard();

  // Video
  if (bare === "youtube.com" || bare === "youtube-nocookie.com" || bare === "youtu.be" || bare === "music.youtube.com") {
    let id: string | null = null;
    if (bare === "youtu.be") id = parts[0] ?? null;
    else if (parts[0] === "watch") id = q.get("v");
    else if (["embed", "shorts", "live", "v"].includes(parts[0] ?? "")) id = parts[1] ?? null;
    const start = readSeconds(q.get("start") ?? q.get("t") ?? (url.hash.startsWith("#t=") ? url.hash.slice(3) : null));
    return embed("youtube", id ?? "", title, start, readSeconds(q.get("end")));
  }
  if (bare === "vimeo.com" || bare === "player.vimeo.com") {
    const at = parts.findIndex((p) => /^\d{1,12}$/.test(p));
    if (at < 0) return embed("vimeo", "", title);
    const hash = q.get("h") ?? (parts[at + 1] && /^[0-9A-Za-z]{4,40}$/.test(parts[at + 1]) ? parts[at + 1] : null);
    const start = readSeconds(url.hash.startsWith("#t=") ? url.hash.slice(3) : null);
    return embed("vimeo", hash ? `${parts[at]}:${hash}` : parts[at], title, start);
  }
  if (bare === "loom.com") {
    if (parts[0] === "share" || parts[0] === "embed") return embed("loom", (parts[1] ?? "").toLowerCase(), title, readSeconds(q.get("t")));
    return asCard();
  }
  if (bare === "drive.google.com") {
    const at = parts.indexOf("d");
    const id = at >= 0 ? parts[at + 1] : q.get("id");
    return embed("drive", id ?? "", title);
  }

  // Google Docs, Slides, Sheets, Forms, Drawings
  if (bare === "docs.google.com") {
    const kinds: Record<string, EmbedProvider> = { document: "docs", presentation: "slides", spreadsheets: "sheets", forms: "forms", drawings: "drawings" };
    const provider = kinds[parts[0] ?? ""];
    if (!provider) return asCard();
    // /document/d/<id>/edit, /document/d/e/<published id>/pub, /forms/d/e/<id>/viewform
    if (parts[1] !== "d") return embed(provider, "", title);
    const published = parts[2] === "e";
    const id = published ? parts[3] : parts[2];
    if (provider === "forms" && !published) {
      // A form's editing address can't be shown to students: they need its "Send" link.
      return { kind: "none", error: "That's the form's editing address. In the form, use Send › link (or embed) and paste that." };
    }
    return embed(provider, `${published ? "e" : "d"}:${id ?? ""}`, title);
  }
  if (bare === "forms.gle") return asCard();

  // Microsoft
  if (bare === "onedrive.live.com") {
    const resid = q.get("resid") ?? q.get("id");
    const auth = q.get("authkey");
    if (!resid) return asCard();
    return embed("office", `od:${resid}${auth ? `:${auth}` : ""}`, title);
  }
  if (bare === "view.officeapps.live.com") {
    const src = q.get("src");
    if (!src || !/^https:\/\//i.test(src)) return asCard();
    let file: URL;
    try {
      file = new URL(src);
    } catch {
      return asCard();
    }
    if (file.username || file.password) return asCard();
    return embed("office", `ov:${encodeURIComponent(file.href)}`, title);
  }

  // Science and math
  if (bare === "phet.colorado.edu") {
    // /sims/html/<name>/latest/<name>_all.html (or _en.html), or /en/simulations/<name>
    const name = parts[0] === "sims" && parts[1] === "html" ? parts[2] : parts[1] === "simulations" || parts[0] === "simulations" ? parts[parts.indexOf("simulations") + 1] : null;
    return name ? embed("phet", name.toLowerCase(), title) : asCard();
  }
  if (bare === "desmos.com") {
    const kind = parts[0];
    if ((kind === "calculator" || kind === "geometry" || kind === "3d") && parts[1]) return embed("desmos", `${kind}:${parts[1]}`, title);
    return asCard();
  }
  if (bare === "geogebra.org") {
    if (parts[0] === "m" && parts[1]) return embed("geogebra", parts[1], title);
    const at = parts.indexOf("id");
    if (parts[0] === "material" && at >= 0) return embed("geogebra", parts[at + 1] ?? "", title);
    return asCard();
  }

  if (bare === "pbslearningmedia.org") {
    // /asset/<name>/ or /asset/<name>/EN/: the interactive by itself. A /resource/ page can't be framed.
    if (parts[0] === "asset" && parts[1] && parts.length <= 3) return embed("pbs", parts[2] ? `${parts[1]}:${parts[2]}` : parts[1], title);
    return asCard();
  }

  // Other teaching tools
  if (bare === "padlet.com") {
    if (parts[0] === "embed" && parts[1]) return embed("padlet", parts[1], title);
    // padlet.com/<user>/<name>-<id>
    const last = parts[parts.length - 1] ?? "";
    const id = /-([a-z0-9]{8,40})$/.exec(last)?.[1];
    return parts.length === 2 && id ? embed("padlet", id, title) : asCard();
  }
  if (bare === "canva.com") {
    if (parts[0] !== "design" || !parts[1]) return asCard();
    const key = parts[2] && parts[2] !== "view" && parts[2] !== "edit" && parts[2] !== "watch" ? parts[2] : null;
    return embed("canva", key ? `${parts[1]}:${key}` : parts[1], title);
  }
  if (bare === "quizlet.com") {
    const id = parts.find((p) => /^\d{1,15}$/.test(p));
    return id ? embed("quizlet", id, title) : asCard();
  }

  return asCard();
}

/** Whether a stored embed is still one we can draw (provider known, id matches its rule). */
export function validEmbed(e: { provider?: unknown; id?: unknown }): e is Pick<Embed, "provider" | "id"> {
  return typeof e.provider === "string" && Object.hasOwn(ID_RULES, e.provider) && typeof e.id === "string" && ID_RULES[e.provider as EmbedProvider].test(e.id);
}

export function validAspect(a: unknown): a is Aspect {
  return typeof a === "string" && (ASPECTS as string[]).includes(a);
}

/** The frame's address, from the provider's template. Null if the embed doesn't check out. */
export function embedSrc(e: Embed): string | null {
  if (!validEmbed(e)) return null;
  const [a, b] = e.id.split(":");
  const time = (start: string, end: string) =>
    [e.start !== null ? `${start}=${e.start}` : null, e.end !== null ? `${end}=${e.end}` : null].filter(Boolean).join("&");
  switch (e.provider) {
    case "youtube": {
      const t = time("start", "end");
      return `https://www.youtube-nocookie.com/embed/${e.id}?rel=0${t ? `&${t}` : ""}`;
    }
    case "vimeo":
      return `https://player.vimeo.com/video/${a}${b ? `?h=${b}` : ""}${e.start !== null ? `#t=${e.start}s` : ""}`;
    case "loom":
      return `https://www.loom.com/embed/${e.id}${e.start !== null ? `?t=${e.start}` : ""}`;
    case "drive":
      return `https://drive.google.com/file/d/${e.id}/preview`;
    case "docs":
      return a === "e" ? `https://docs.google.com/document/d/e/${b}/pub?embedded=true` : `https://docs.google.com/document/d/${b}/preview`;
    case "slides":
      return a === "e" ? `https://docs.google.com/presentation/d/e/${b}/embed` : `https://docs.google.com/presentation/d/${b}/embed`;
    case "sheets":
      return a === "e" ? `https://docs.google.com/spreadsheets/d/e/${b}/pubhtml?widget=true&headers=false` : `https://docs.google.com/spreadsheets/d/${b}/preview`;
    case "forms":
      return `https://docs.google.com/forms/d/e/${b}/viewform?embedded=true`;
    case "drawings":
      return a === "e" ? `https://docs.google.com/drawings/d/e/${b}?w=960` : `https://docs.google.com/drawings/d/${b}/preview`;
    case "office": {
      if (a === "od") {
        const [, resid, auth] = e.id.split(":");
        return `https://onedrive.live.com/embed?resid=${encodeURIComponent(resid)}${auth ? `&authkey=${encodeURIComponent(auth)}` : ""}&em=2`;
      }
      const file = decodeURIComponent(e.id.slice(3));
      return /^https:\/\//.test(file) ? `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(file)}` : null;
    }
    case "phet":
      return `https://phet.colorado.edu/sims/html/${e.id}/latest/${e.id}_all.html`;
    case "desmos":
      return `https://www.desmos.com/${a}/${b}?embed`;
    case "geogebra":
      return `https://www.geogebra.org/material/iframe/id/${e.id}`;
    case "pbs":
      return `https://www.pbslearningmedia.org/asset/${a}/${b ? `${b}/` : ""}`;
    case "padlet":
      return `https://padlet.com/embed/${e.id}`;
    case "canva":
      return `https://www.canva.com/design/${a}/${b ? `${b}/` : ""}view?embed`;
    case "quizlet":
      return `https://quizlet.com/${e.id}/flashcards/embed`;
  }
}

/** "Can't see it? Open it in a new tab": the provider's own page for it. */
export function embedPageUrl(e: Embed): string | null {
  if (!validEmbed(e)) return null;
  const [a, b] = e.id.split(":");
  switch (e.provider) {
    case "youtube":
      return `https://www.youtube.com/watch?v=${e.id}${e.start !== null ? `&t=${e.start}s` : ""}`;
    case "vimeo":
      return `https://vimeo.com/${a}${b ? `/${b}` : ""}`;
    case "loom":
      return `https://www.loom.com/share/${e.id}`;
    case "drive":
      return `https://drive.google.com/file/d/${e.id}/view`;
    case "docs":
      return a === "e" ? `https://docs.google.com/document/d/e/${b}/pub` : `https://docs.google.com/document/d/${b}/view`;
    case "slides":
      return a === "e" ? `https://docs.google.com/presentation/d/e/${b}/pub` : `https://docs.google.com/presentation/d/${b}/view`;
    case "sheets":
      return a === "e" ? `https://docs.google.com/spreadsheets/d/e/${b}/pubhtml` : `https://docs.google.com/spreadsheets/d/${b}/view`;
    case "forms":
      return `https://docs.google.com/forms/d/e/${b}/viewform`;
    case "drawings":
      return a === "e" ? `https://docs.google.com/drawings/d/e/${b}` : `https://docs.google.com/drawings/d/${b}/view`;
    case "office":
      return embedSrc(e);
    case "phet":
      return `https://phet.colorado.edu/sims/html/${e.id}/latest/${e.id}_all.html`;
    case "desmos":
      return `https://www.desmos.com/${a}/${b}`;
    case "geogebra":
      return `https://www.geogebra.org/m/${e.id}`;
    case "pbs":
      return embedSrc(e);
    case "padlet":
      return `https://padlet.com/embed/${e.id}`;
    case "canva":
      return `https://www.canva.com/design/${a}/${b ? `${b}/` : ""}view`;
    case "quizlet":
      return `https://quizlet.com/${e.id}`;
  }
}

/** The iframe's sandbox: scripts and the site's own storage, never top-level navigation or pop-ups without a click. */
export function embedSandbox(e: Pick<Embed, "provider">): string {
  const base = "allow-scripts allow-same-origin allow-presentation";
  // Forms need to submit; tools that open links do so in a new tab.
  const extra = e.provider === "forms" ? " allow-forms" : " allow-popups allow-popups-to-escape-sandbox";
  return base + extra;
}
