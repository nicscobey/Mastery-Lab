import { embedPageUrl, embedSrc, readEmbed, type Embed, type EmbedProvider } from "@/lib/embeds";

// Notes made of files a teacher already has (docs/notes-design.md): slides, a
// student page and a finished page, each a Google file or one uploaded here.
// Pure: used by the screens and the server, and unit-tested in
// lib/test/notes.test.ts. A Google file is kept as its checked id, and every
// address is built here from it, never from what someone pasted.

export type PartName = "slides" | "student" | "finished";
export const PARTS: { id: PartName; label: string; about: string }[] = [
  { id: "slides", label: "Slides", about: "What you show in class." },
  { id: "student", label: "Student page", about: "The page with blanks." },
  { id: "finished", label: "Finished page", about: "With the words filled in." },
];
/** "Slides, student page, finished page". */
export function partList(parts: { part: PartName }[]): string {
  const all = PARTS.filter((p) => parts.some((x) => x.part === p.id)).map((p) => p.label.toLowerCase()).join(", ");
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
};

/** A part's row in the database, with its stored file. */
export const NOTE_PARTS = "note_parts(part, provider, google_id, sharing, school, content_files(id, name, mime, bytes))";
export type NotePartRow = {
  part: PartName;
  provider: GoogleFile["provider"] | null;
  google_id: string | null;
  sharing: Sharing | null;
  school: boolean;
  content_files: { id: string; name: string; mime: string; bytes: number | string } | null;
};
export const toPart = (r: NotePartRow): NotesPart => ({
  part: r.part,
  google: r.provider && r.google_id ? { provider: r.provider, id: r.google_id } : null,
  file: r.content_files && { ...r.content_files, bytes: Number(r.content_files.bytes) },
  sharing: r.sharing,
  school: r.school,
});
export const toParts = (rows: NotePartRow[] | null | undefined): NotesPart[] => PARTS.flatMap((p) => (rows ?? []).filter((r) => r.part === p.id).map(toPart));

const NOT_GOOGLE = "That isn’t a link to a Google Doc, Google Slides or a file in Google Drive. Upload the file instead.";

/** The Google file a pasted link points at, or what's wrong with it in plain words. */
export function readGoogleLink(text: string): { google: GoogleFile } | { error: string } {
  const t = text.trim();
  if (!t) return { error: "Paste the link from Google Drive." };
  if (/\/folders\/|\/drive\/u?\/?\d*\/?(my-drive|shared-with-me)/i.test(t)) return { error: "That link goes to a folder. Open the file itself, and copy its link." };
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

/** "Periods 2 and 3 have the finished page"; "" when none do. */
export function givenWords(given: string[], periods: { id: string; label: string }[]): string {
  const have = periods.filter((p) => given.includes(p.id));
  if (have.length === 0) return "";
  if (have.length === periods.length && periods.length > 1) return "Every period has the finished page";
  return `${periodNames(have.map((p) => p.label))} ${have.length === 1 ? "has" : "have"} the finished page`;
}

/** What the slides are opened with: Google, or the uploaded file through its own address. */
export const notesFilePath = (noteId: string, part: PartName) => `/notes/${noteId}/${part}`;
export const presentHref = (noteId: string, parts: NotesPart[]): string | null => {
  const s = parts.find((p) => p.part === "slides");
  return s ? (s.google ? presentUrl(s.google) : s.file ? notesFilePath(noteId, "slides") : null) : null;
};

/** After "Remove the notes?": what doesn't happen to their files. */
export const REMOVED_NOTES = " Your files stay where they are, in Google Drive or your storage.";
