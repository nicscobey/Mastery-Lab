import { embedPageUrl, embedSrc, PROVIDER_LABELS, readEmbed, type Embed, type EmbedProvider } from "@/lib/embeds";

// Notes made of files a teacher already has (docs/notes-design.md): slides, a
// handout and an answer key, each a Google file or one uploaded here, and
// videos by link.
// Pure: used by the screens and the server, and unit-tested in
// lib/test/notes.test.ts. A Google file is kept as its checked id, and every
// address is built here from it, never from what someone pasted.

/** On screen: Slides, Handout and Answer key (Nic, Dec 28, 2026). */
export type PartName = "slides" | "student" | "finished";
export const PARTS: { id: PartName; label: string; about: string }[] = [
  { id: "slides", label: "Slides", about: "What you show in class." },
  { id: "student", label: "Handout", about: "What students get, such as a page with blanks." },
  { id: "finished", label: "Answer key", about: "The handout with the words filled in." },
];
/** "1 video", "3 videos". */
export const videoCount = (n: number) => `${n} video${n === 1 ? "" : "s"}`;
/** "Slides, handout, answer key, 2 videos". */
export function partList(parts: { part: PartName }[], videos = 0): string {
  const all = [...PARTS.filter((p) => parts.some((x) => x.part === p.id)).map((p) => p.label.toLowerCase()), ...(videos ? [videoCount(videos)] : [])].join(", ");
  return all.charAt(0).toUpperCase() + all.slice(1);
}

/** What a check of a Google file's sharing found: anyone with the link, not, gone, or no answer. */
export type Sharing = "open" | "closed" | "missing" | "unknown";

export type GoogleFile = { provider: Extract<EmbedProvider, "docs" | "slides" | "drive">; id: string };
export type NotesFile = { id: string; name: string; mime: string; bytes: number };
export type NotesPart = {
  part: PartName;
  google: GoogleFile | null;
  /** Null for a Google file, or a stored one that can't be read. */
  file: NotesFile | null;
  sharing: Sharing | null;
  /** The teacher says everyone at their school can open it. */
  school: boolean;
  /** Made in STEMwise, from its slides (docs/made-notes-design.md). */
  made?: true;
};

/** A part's row in the database, with its stored file. */
export const NOTE_PARTS = "note_parts(part, provider, google_id, sharing, school, content_files(id, name, mime, bytes))";
export type NotePartRow = {
  part: PartName;
  provider: GoogleFile["provider"] | "made" | null;
  google_id: string | null;
  sharing: Sharing | null;
  school: boolean;
  content_files: { id: string; name: string; mime: string; bytes: number | string } | null;
};
export const toPart = (r: NotePartRow): NotesPart => ({
  part: r.part,
  google: r.provider && r.provider !== "made" && r.google_id ? { provider: r.provider, id: r.google_id } : null,
  file: r.content_files && { ...r.content_files, bytes: Number(r.content_files.bytes) },
  sharing: r.sharing,
  school: r.school,
  ...(r.provider === "made" && { made: true as const }),
});
export const madeHere = (parts: Pick<NotesPart, "made">[]) => parts.some((p) => p.made);
export const toParts = (rows: NotePartRow[] | null | undefined): NotesPart[] => PARTS.flatMap((p) => (rows ?? []).filter((r) => r.part === p.id).map(toPart));

export type VideoRef = { provider: Extract<EmbedProvider, "youtube" | "vimeo" | "loom" | "drive">; id: string; start: number | null };
export type NotesVideo = {
  id: string;
  title: string;
  video: VideoRef;
  /** The part it opens with: the handout at once, the answer key once a period has it. */
  comesWith: "student" | "finished";
  sharing: Sharing;
  school: boolean;
};
export const COMES_WITH: { id: NotesVideo["comesWith"]; label: string; says: string }[] = [
  { id: "student", label: "With the handout", says: "As soon as the notes are shown." },
  { id: "finished", label: "With the answer key", says: "For a video that gives the answers. It opens when you give a period the answer key." },
];
export const VIDEO_TITLE_MAX = 200;

/** The videos' rows in the database. */
export const NOTE_VIDEOS = "note_videos(id, position, title, provider, video_id, start_seconds, comes_with, sharing, school)";
export type NoteVideoRow = {
  id: string;
  position?: number;
  title: string;
  provider: VideoRef["provider"];
  video_id: string;
  start_seconds: number | null;
  comes_with: NotesVideo["comesWith"];
  sharing: Sharing;
  school: boolean;
};
export const toVideos = (rows: NoteVideoRow[] | null | undefined): NotesVideo[] =>
  [...(rows ?? [])]
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((r) => ({ id: r.id, title: r.title, video: { provider: r.provider, id: r.video_id, start: r.start_seconds }, comesWith: r.comes_with, sharing: r.sharing, school: r.school }));

export const videoSite = (v: Pick<VideoRef, "provider">) => PROVIDER_LABELS[v.provider];
const videoEmbed = (v: VideoRef): Embed => ({ provider: v.provider, id: v.id, title: "", aspect: "16:9", start: v.start, end: null });
/** To play it on the page. */
export const playUrl = (v: VideoRef) => embedSrc(videoEmbed(v));
/** On its own site, in a new tab. */
export const watchUrl = (v: VideoRef) => embedPageUrl(videoEmbed(v))!;

const FOLDER = /\/folders\/|\/drive\/u?\/?\d*\/?(my-drive|shared-with-me)/i;
const isVideoSite = (p: EmbedProvider): p is VideoRef["provider"] => p === "youtube" || p === "vimeo" || p === "loom" || p === "drive";

/** The video a pasted link points at, or what's wrong with it in plain words. */
export function readVideoLink(text: string): { video: VideoRef } | { error: string } {
  const t = text.trim();
  if (!t) return { error: "Paste a link to the video." };
  if (FOLDER.test(t)) return { error: "That link goes to a folder. Open the video itself, and copy its link." };
  const r = readEmbed(t);
  if (r.kind === "embed" && isVideoSite(r.embed.provider)) return { video: { provider: r.embed.provider, id: r.embed.id, start: r.embed.start } };
  if (r.kind === "none") return { error: r.error };
  return { error: "That isn’t a link to a video. Use one from Google Drive, YouTube, Vimeo or Loom." };
}

const NOT_GOOGLE = "That isn’t a link to a Google Doc, Google Slides or a file in Google Drive. Upload the file instead.";

/** The Google file a pasted link points at, or what's wrong with it in plain words. */
export function readGoogleLink(text: string): { google: GoogleFile } | { error: string } {
  const t = text.trim();
  if (!t) return { error: "Paste the link from Google Drive." };
  if (FOLDER.test(t)) return { error: "That link goes to a folder. Open the file itself, and copy its link." };
  const r = readEmbed(t);
  if (r.kind !== "embed") return { error: NOT_GOOGLE };
  const { provider, id } = r.embed;
  return provider === "docs" || provider === "slides" || provider === "drive" ? { google: { provider, id } } : { error: NOT_GOOGLE };
}

const KIND: Record<GoogleFile["provider"], string> = { docs: "Google Docs", slides: "Google Slides", drive: "Google Drive" };
export const googleKind = (g: GoogleFile) => KIND[g.provider];

const embedOf = (g: GoogleFile): Embed => ({ ...g, title: "", aspect: "doc", start: null, end: null });
/** The id of a shared file; null for one published to the web, which has no file behind its address. */
const fileId = (g: GoogleFile) => (g.provider === "drive" ? g.id : g.id.startsWith("d:") ? g.id.slice(2) : null);
const base = (g: GoogleFile) => (g.provider === "drive" ? "https://drive.google.com/file/d/" : g.provider === "docs" ? "https://docs.google.com/document/d/" : "https://docs.google.com/presentation/d/");

/** In a frame on the page. */
export const frameUrl = (g: GoogleFile) => embedSrc(embedOf(g));
/** To read it in a new tab. */
export const readUrl = (g: GoogleFile) => embedPageUrl(embedOf(g))!;
/** For the teacher, to change it in Google. */
export const editUrl = (g: GoogleFile) => (fileId(g) && g.provider !== "drive" ? `${base(g)}${fileId(g)}/edit` : readUrl(g));
/** Slides, full screen; anything else, as Google shows it. */
export const presentUrl = (g: GoogleFile) => (g.provider === "slides" && fileId(g) ? `${base(g)}${fileId(g)}/present` : readUrl(g));
/** Google's own "Make a copy" page. Null for what can't be copied to type in. */
export const copyUrl = (g: GoogleFile) => (fileId(g) && g.provider !== "drive" ? `${base(g)}${fileId(g)}/copy` : null);
/** A PDF of it, to print. */
export const pdfUrl = (g: GoogleFile) => (!fileId(g) || g.provider === "drive" ? null : `${base(g)}${fileId(g)}/export${g.provider === "docs" ? "?format=pdf" : "/pdf"}`);
/** Asked without anyone signed in, to see whether anyone with the link can open it. Null: published to the web, so they can. */
export const sharingUrl = (g: GoogleFile) => (fileId(g) ? `${base(g)}${fileId(g)}/${g.provider === "drive" ? "view" : "preview"}` : null);

/** What Google's answer, to someone not signed in, says about a file's sharing. */
export function sharingFrom(status: number, location: string | null): Sharing {
  if (status === 200) return "open";
  if (status === 404 || status === 410) return "missing";
  if (status === 401 || status === 403) return "closed";
  if (status >= 300 && status < 400 && location) {
    let to: URL;
    try {
      to = new URL(location, "https://docs.google.com");
    } catch {
      return "unknown";
    }
    if (to.protocol === "https:" && to.hostname === "accounts.google.com") return "closed";
  }
  return "unknown";
}

/** The site that says whether anyone can watch a video, and its title. Google Drive is asked like any Google file. */
const OEMBED = { youtube: "https://www.youtube.com/oembed?format=json&url=", vimeo: "https://vimeo.com/api/oembed.json?url=", loom: "https://www.loom.com/v1/oembed?format=json&url=" };
export const videoCheckUrl = (v: VideoRef) => (v.provider === "drive" ? null : `${OEMBED[v.provider]}${encodeURIComponent(watchUrl({ ...v, start: null }))}`);
/** What that site's answer says: 401 and 403 for private, or not allowed on other sites. */
export function videoSharingFrom(status: number): Sharing {
  if (status === 200) return "open";
  if (status === 401 || status === 403) return "closed";
  return status === 400 || status === 404 || status === 410 ? "missing" : "unknown";
}

/** What to say under a part. `fix`: students can't open it, and the steps that fix it help. */
export function partStatus(p: Pick<NotesPart, "part" | "google" | "file" | "sharing" | "school">): { kind: "good" | "warn"; text: string; fix: boolean } {
  const good = (text: string) => ({ kind: "good" as const, text, fix: false });
  const warn = (text: string, fix = false) => ({ kind: "warn" as const, text, fix });
  if (!p.google) {
    if (!p.file) return warn("This file can’t be read. Choose it again.");
    return good(p.part === "slides" ? "Uploaded. Students don’t see it." : p.part === "student" ? "Students can open this." : "Ready. Students can’t see it until you give it to them.");
  }
  if (p.sharing === "missing") return warn("Google can’t find this file. It may have been deleted. Paste its link again.");
  if (p.part === "slides") return good(p.sharing === "closed" ? "This isn’t shared, and that’s fine. Students don’t need it." : "Ready to present. Students don’t see it.");
  const later = p.part === "finished" ? " Students can’t see it until you give it to them." : "";
  if (p.sharing === "open") return good(p.part === "student" ? "Students can open this." : `Ready.${later}`);
  if (p.school) return good(`Shared with everyone at your school, you said.${later || " Try it with a student."}`);
  if (p.sharing === "closed") return warn(p.part === "student" ? "Students can’t open this yet. It isn’t shared in Google." : "Students won’t be able to open this. It isn’t shared in Google.", true);
  return warn("Google didn’t answer, so we don’t know if students can open this. Check again.", true);
}

/** Students would press it and get Google's sign-in page. */
export const studentsStuck = (p: NotesPart) => p.part !== "slides" && p.google !== null && !p.school && (p.sharing === "closed" || p.sharing === "missing");

const byNumber = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
/** "Period 2", "Periods 2 and 3", "Periods 1, 2 and 3", or the names as they are. */
export function periodNames(labels: string[]): string {
  const sorted = [...labels].sort(byNumber);
  const numbers = sorted.map((l) => /^period\s+(\S+)$/i.exec(l.trim())?.[1]);
  const and = (x: string[]) => (x.length < 2 ? (x[0] ?? "") : `${x.slice(0, -1).join(", ")} and ${x.at(-1)}`);
  return sorted.length > 1 && numbers.every(Boolean) ? `Periods ${and(numbers as string[])}` : and(sorted);
}

/** The periods that can open the notes, and of those the ones with the answer key. Either comes with its own videos. */
export type WhoHas = { handout: string[]; answers: string[] };
type Period = { id: string; label: string };
/** As the notes are set, shown or not. `waits`: periods that can't open them though others can. */
export function whoIsSet(n: { waits: string[]; given: string[] }, periods: Period[]): WhoHas {
  const handout = periods.filter((p) => !n.waits.includes(p.id)).map((p) => p.id);
  return { handout, answers: handout.filter((id) => n.given.includes(id)) };
}
export const NOBODY: WhoHas = { handout: [], answers: [] };
const namesOf = (ids: string[], periods: Period[]) => periodNames(periods.filter((p) => ids.includes(p.id)).map((p) => p.label));
/** "Every period has the handout, and Period 2 has the answer key". */
export function whoWords(who: WhoHas, periods: Period[]): string {
  if (who.handout.length === 0) return "Hidden from students";
  const answers = givenWords(who.answers, periods);
  // With one period, or both the same: said once.
  if (who.answers.length === who.handout.length) return who.handout.length === periods.length ? answers : `Only ${answers.replace(" the answer key", " these notes, with the answer key")}`;
  const have = who.handout.length === periods.length && periods.length > 1 ? "Every period has" : `${who.handout.length < periods.length ? "Only " : ""}${namesOf(who.handout, periods)} ${who.handout.length === 1 ? "has" : "have"}`;
  return `${have} the handout${answers && `, and ${answers.replace(/^Every/, "every")}`}`;
}
/** "Only Period 2 can see them"; every one of them: "Students can see them". */
export const seenWords = (who: WhoHas, periods: Period[]) => (who.handout.length === 0 && periods.length > 0 ? "No period can see them yet" : who.handout.length < periods.length ? `Only ${namesOf(who.handout, periods)} can see them` : "Students can see them");

/** "Periods 2 and 3 have the answer key"; "" when none do. */
export function givenWords(given: string[], periods: { id: string; label: string }[]): string {
  const have = periods.filter((p) => given.includes(p.id));
  if (have.length === 0) return "";
  if (have.length === periods.length && periods.length > 1) return "Every period has the answer key";
  return `${periodNames(have.map((p) => p.label))} ${have.length === 1 ? "has" : "have"} the answer key`;
}

/** Beside `givenWords`: "Period 3 doesn’t have it yet", as for one added after the others got it. "" when none do, or all. */
export function notYetWords(given: string[], periods: { id: string; label: string }[]): string {
  const not = periods.filter((p) => !given.includes(p.id));
  return not.length === 0 || not.length === periods.length ? "" : `${periodNames(not.map((p) => p.label))} ${not.length === 1 ? "doesn’t" : "don’t"} have it yet`;
}

/** What to say under a video, as `partStatus` does. `given`: some period has the answer key. */
export function videoStatus(v: Pick<NotesVideo, "video" | "comesWith" | "sharing" | "school">, given = false): { kind: "good" | "warn"; text: string; fix: boolean } {
  const drive = v.video.provider === "drive";
  const site = videoSite(v.video);
  if (v.sharing === "open") return { kind: "good", text: v.comesWith === "student" ? "Students can watch this." : given ? "Periods with the answer key can watch this." : "Ready. Students can’t watch it until you give them the answer key.", fix: false };
  if (v.school && v.sharing !== "missing") return { kind: "good", text: "Shared with everyone at your school, you said. Try it with a student.", fix: false };
  const text = {
    missing: `${site} can’t find this video. It may be private or deleted.`,
    closed: drive ? "Students can’t watch this yet. It isn’t shared in Google." : `Students can’t watch this yet. It’s private, or its owner doesn’t let it play on other sites.`,
    unknown: `${site} didn’t answer, so we don’t know if students can watch this. Check again.`,
  }[v.sharing];
  return { kind: "warn", text, fix: true };
}
/** It won't play for students. */
export const videoStuck = (v: Pick<NotesVideo, "sharing" | "school">) => v.sharing === "missing" || (v.sharing === "closed" && !v.school);

/** The steps that let students watch it, on its own site. */
export const VIDEO_STEPS: Record<VideoRef["provider"], string[]> = {
  drive: ["Open it and press Share.", "Under General access, pick Anyone with the link."],
  youtube: ["Open the video in YouTube Studio.", "Set Visibility to Unlisted. Only people with the link can find it.", "Under Show more, tick Allow embedding."],
  vimeo: ["Open the video’s privacy settings.", "Let anyone with the link watch it, and let it be embedded anywhere."],
  loom: ["Open the video and press Share.", "Let anyone with the link watch it."],
};

/** Something only periods with the answer key can open. */
export const hasAnswers = (parts: { part: PartName }[], videos: Pick<NotesVideo, "comesWith">[]) => parts.some((p) => p.part === "finished") || videos.some((v) => v.comesWith === "finished");
/** Something that comes with the handout. */
export const hasHandout = (parts: { part: PartName }[], videos: Pick<NotesVideo, "comesWith">[]) => parts.some((p) => p.part === "student") || videos.some((v) => v.comesWith === "student");
/** Something a student can open, now or once it's given. */
export const forStudents = (parts: { part: PartName }[], videos: unknown[]) => videos.length > 0 || parts.some((p) => p.part !== "slides");

/** What the slides are opened with: Google, or the uploaded file through its own address. */
export const notesFilePath = (noteId: string, part: PartName) => `/notes/${noteId}/${part}`;
export const presentHref = (noteId: string, parts: NotesPart[]): string | null => {
  const s = parts.find((p) => p.part === "slides");
  if (s?.made) return `/present/notes/${noteId}`;
  return s ? (s.google ? presentUrl(s.google) : s.file ? notesFilePath(noteId, "slides") : null) : null;
};

/** After "Remove the notes?": what happens to what's in them. */
export const removedNotes = (made = false) =>
  made ? " The slides you made in them will be gone, and can’t be brought back." : " Your files stay where they are, in Google Drive or your storage.";
