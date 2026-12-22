// The list of files in a .zip, read through a function that returns pieces of
// it. The browser gives pieces of the teacher's file (a course export can be
// hundreds of MB), and the server gives pieces of the upload it has in memory.
// Canvas writes ZIP64 sizes even in small archives (lib/zip-reader.ts).

import { COURSE_LIMITS, CourseImportError } from "./limits";

export type ReadRange = (start: number, length: number) => Promise<Uint8Array> | Uint8Array;

export type ZipEntry = {
  name: string;
  method: number;
  crc: number;
  compressedSize: number;
  size: number;
  localOffset: number;
};

const MAX32 = 0xffffffff;
const MAX16 = 0xffff;
const NOT_ZIP = "That file isn't a Canvas course export. Upload the .imscc file Canvas gave you, without unzipping it.";
const DAMAGED = "That file looks damaged or cut short. Download the export from Canvas again, then try once more.";

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** A path that stays inside the archive. Nothing is ever written to disk, but a file that tries this isn't from Canvas. */
export const safePath = (name: string) =>
  name.length > 0 &&
  name.length <= 1000 &&
  !/[\u0000-\u001f\\]/.test(name) &&
  !/^([a-z]:|\/)/i.test(name) &&
  !name.split("/").includes("..");

/** Every file in the archive. Folders and encrypted files are left out. */
export async function listZip(read: ReadRange, totalBytes: number): Promise<ZipEntry[]> {
  const piece = async (start: number, length: number) => {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < 0 || length < 0 || start + length > totalBytes) {
      throw new CourseImportError(DAMAGED);
    }
    const bytes = await read(start, length);
    if (bytes.byteLength !== length) throw new CourseImportError(DAMAGED);
    return bytes;
  };
  if (totalBytes < 22) throw new CourseImportError(NOT_ZIP);

  // The end record is in the last 64 KB (a comment can follow it).
  const tailStart = Math.max(0, totalBytes - 22 - MAX16);
  const tail = await piece(tailStart, totalBytes - tailStart);
  const t = view(tail);
  let end = -1;
  for (let o = tail.byteLength - 22; o >= 0; o -= 1) {
    if (t.getUint32(o, true) === 0x06054b50) {
      end = o;
      break;
    }
  }
  if (end < 0) throw new CourseImportError(NOT_ZIP);

  let count = t.getUint16(end + 10, true);
  let size = t.getUint32(end + 12, true);
  let offset = t.getUint32(end + 16, true);
  if (count === MAX16 || size === MAX32 || offset === MAX32) {
    const locatorAt = tailStart + end - 20;
    const locator = view(await piece(locatorAt, 20));
    if (locator.getUint32(0, true) !== 0x07064b50) throw new CourseImportError(DAMAGED);
    const big = view(await piece(Number(locator.getBigUint64(8, true)), 56));
    if (big.getUint32(0, true) !== 0x06064b50) throw new CourseImportError(DAMAGED);
    count = Number(big.getBigUint64(32, true));
    size = Number(big.getBigUint64(40, true));
    offset = Number(big.getBigUint64(48, true));
  }
  // Checked before the list is read: a made-up count can't make it huge.
  if (count > COURSE_LIMITS.entries || size > COURSE_LIMITS.entries * 1200) {
    throw new CourseImportError(`That export holds more than ${COURSE_LIMITS.entries.toLocaleString("en-US")} files, which is too many to import.`);
  }

  const dir = await piece(offset, size);
  const d = view(dir);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > dir.byteLength || d.getUint32(p, true) !== 0x02014b50) throw new CourseImportError(DAMAGED);
    const flags = d.getUint16(p + 8, true);
    const nameLength = d.getUint16(p + 28, true);
    const extraLength = d.getUint16(p + 30, true);
    const commentLength = d.getUint16(p + 32, true);
    const extraEnd = p + 46 + nameLength + extraLength;
    if (extraEnd > dir.byteLength) throw new CourseImportError(DAMAGED);
    const entry: ZipEntry = {
      name: decoder.decode(dir.subarray(p + 46, p + 46 + nameLength)),
      method: d.getUint16(p + 10, true),
      crc: d.getUint32(p + 16, true),
      compressedSize: d.getUint32(p + 20, true),
      size: d.getUint32(p + 24, true),
      localOffset: d.getUint32(p + 42, true),
    };
    // ZIP64 sizes: only the fields that are 0xFFFFFFFF above, in this order.
    for (let e = p + 46 + nameLength; e + 4 <= extraEnd; ) {
      const id = d.getUint16(e, true);
      const len = d.getUint16(e + 2, true);
      const stop = Math.min(e + 4 + len, extraEnd);
      if (id === 1) {
        let f = e + 4;
        for (const key of ["size", "compressedSize", "localOffset"] as const) {
          if (entry[key] === MAX32 && f + 8 <= stop) {
            entry[key] = Number(d.getBigUint64(f, true));
            f += 8;
          }
        }
      }
      e += 4 + len;
    }
    p = extraEnd + commentLength;
    if (entry.name.endsWith("/") || (flags & 1) !== 0) continue;
    if (!safePath(entry.name)) throw new CourseImportError("That file holds a file name Canvas wouldn't make, so it wasn't opened.");
    entries.push(entry);
  }
  return entries;
}

/** Where an entry's (still compressed) bytes start. */
export async function dataOffset(read: ReadRange, entry: ZipEntry): Promise<number> {
  const header = await read(entry.localOffset, 30);
  if (header.byteLength !== 30) throw new CourseImportError(DAMAGED);
  const h = view(header);
  if (h.getUint32(0, true) !== 0x04034b50) throw new CourseImportError(DAMAGED);
  return entry.localOffset + 30 + h.getUint16(26, true) + h.getUint16(28, true);
}

/** The files phase 1 reads. Pictures, videos, documents and page text stay on the teacher's computer. */
export const isNeeded = (name: string) =>
  name === SIZES_FILE ||
  (/^(imsmanifest\.xml|course_settings\/[^/]+\.xml|non_cc_assessments\/[^/]+\.(xml|qti)|[^/]+\.xml|[^/]+\/[^/]+\.xml)$/i.test(name) &&
    !/^(web_resources|wiki_content)\//i.test(name)) ||
  // R5: pages, the syllabus and assignments' instructions (text only; their files stay on the teacher's computer).
  /^(wiki_content\/[^/]+\.html?|course_settings\/syllabus\.html|[^/]+\/[^/]+\.html?)$/i.test(name) && !/^web_resources\//i.test(name);

/**
 * The sizes of the export's own files (web_resources), which aren't uploaded:
 * the browser lists them here, so the review can say how much the pages' files
 * come to.
 */
export const SIZES_FILE = "stemwise-file-sizes.json";

/** The export's own files (web_resources) and their sizes, unpacked. */
export function fileSizes(entries: { name: string; size: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of entries) if (/^web_resources\//i.test(e.name) && !e.name.endsWith("/")) out[e.name] = e.size;
  return out;
}
