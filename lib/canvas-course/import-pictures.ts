// Runs in the browser during the import's review step (P2;
// docs/number-and-picture-questions-design.md, "Canvas import of pictures"):
// takes each picture the questions use out of the teacher's export, shrinks
// it as the question editor does, and uploads it. What happened to each file
// is saved with the import, which the database reads when it makes the
// questions.

import { PictureError, PICTURE_IN_MAX, type ShrunkPicture } from "@/lib/picture-shrink";
import { drawJoined, joinedPieces } from "./joined-pictures";
import type { ImportPicture } from "./report";
import { dataOffset, listZip, type ReadRange, type ZipEntry } from "./zip-directory";

const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

/** What kind of picture its first bytes say: Canvas names a hot spot's picture with no ending. */
export function pictureType(b: Uint8Array): string | undefined {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return TYPES.png;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return TYPES.jpg;
  if (ascii(0, 4) === "GIF8") return TYPES.gif;
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return TYPES.webp;
  return undefined;
}

/** A file's own bytes, unpacked. */
export async function readZipFile(zip: Blob, entry: ZipEntry): Promise<Blob> {
  const read: ReadRange = async (start, length) => new Uint8Array(await zip.slice(start, start + length).arrayBuffer());
  const start = await dataOffset(read, entry);
  const packed = zip.slice(start, start + entry.compressedSize);
  if (entry.method === 0) return packed;
  if (entry.method !== 8) throw new PictureError("unusable");
  return new Response(packed.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob();
}

/** The export's files by name; a name Canvas wrote with other letters or accents still matches. */
export async function exportFiles(zip: Blob): Promise<(name: string) => ZipEntry | undefined> {
  const read: ReadRange = async (start, length) => new Uint8Array(await zip.slice(start, start + length).arrayBuffer());
  const entries = await listZip(read, zip.size);
  const exact = new Map(entries.map((e) => [e.name, e]));
  const loose = new Map(entries.map((e) => [e.name.normalize("NFC").toLowerCase(), e]));
  return (name) => exact.get(name) ?? loose.get(name.normalize("NFC").toLowerCase());
}

export type PictureWork = {
  zip: Blob;
  files: string[];
  teacherId: string;
  /** Draws several pictures and the words between them as one. */
  join?: (pieces: (Blob | string)[]) => Promise<File>;
  shrink: (file: File) => Promise<ShrunkPicture>;
  /** Puts the file in the teacher's folder; false if it didn't arrive. */
  upload: (path: string, picture: ShrunkPicture) => Promise<boolean>;
  /** Each file as it's settled: ready, or why it can't be used. Null: the upload didn't arrive (try again). */
  done: (file: string, result: ImportPicture | null) => void;
  /** Several at once: shrinking waits on the computer, uploading on the network. */
  together?: number;
  newId?: () => string;
};

/** One picture file: out of the export, shrunk, uploaded. */
export async function preparePicture(find: (name: string) => ZipEntry | undefined, w: PictureWork, file: string): Promise<ImportPicture | null> {
  let picture: File;
  const pieces = joinedPieces(file);
  if (pieces) {
    const got = await Promise.all(pieces.map((p) => (p.kind === "words" ? p.text : readPicture(find, w.zip, p.name))));
    const problem = got.find((g) => typeof g === "object" && "problem" in g);
    if (problem) return problem as ImportPicture;
    try {
      picture = await (w.join ?? drawJoined)(got as (Blob | string)[]);
    } catch {
      return { problem: "unusable" };
    }
  } else {
    const got = await readPicture(find, w.zip, file);
    if ("problem" in got) return got;
    picture = got;
  }
  let shrunk: ShrunkPicture;
  try {
    shrunk = await w.shrink(picture);
  } catch {
    return { problem: "unusable" };
  }
  const path = `${w.teacherId}/${(w.newId ?? (() => crypto.randomUUID()))()}.${shrunk.ext}`;
  if (!(await w.upload(path, shrunk))) return null;
  return { path, width: shrunk.width, height: shrunk.height };
}

/** One file out of the export, with its kind; or why it can't be used. */
async function readPicture(find: (name: string) => ZipEntry | undefined, zip: Blob, file: string): Promise<File | { problem: "missing" | "unusable" }> {
  const entry = find(file);
  if (!entry) return { problem: "missing" };
  const name = file.split("/").pop() ?? file;
  const named = name.includes(".") ? TYPES[name.split(".").pop()!.toLowerCase()] : null;
  if (named === undefined || entry.size > PICTURE_IN_MAX || entry.size === 0) return { problem: "unusable" };
  try {
    const bytes = await readZipFile(zip, entry);
    const type = named ?? pictureType(new Uint8Array(await bytes.slice(0, 12).arrayBuffer()));
    if (!type) return { problem: "unusable" };
    return new File([bytes], name, { type });
  } catch {
    return { problem: "unusable" };
  }
}

/** Every file, a few at a time. */
export async function preparePictures(w: PictureWork): Promise<void> {
  const find = await exportFiles(w.zip);
  const queue = [...w.files];
  const worker = async () => {
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      w.done(file, await preparePicture(find, w, file));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, w.together ?? 3) }, worker));
}
