// Opens an uploaded course export on the server. The file came from a browser,
// so none of it is trusted: every size is checked before unpacking, and
// unpacking itself stops at the size the file claimed (a "zip bomb" claims
// little and unpacks to gigabytes).

import { inflateRawSync } from "node:zlib";
import { COURSE_LIMITS, CourseImportError } from "./limits";
import { dataOffset, fileSizes, isNeeded, listZip, SIZES_FILE, type ReadRange } from "./zip-directory";

const TOO_BIG = "That course has more questions and settings than STEMwise can import at once.";

/** The files the import reads, by path. */
export async function openCourseExport(data: Uint8Array): Promise<Map<string, Uint8Array>> {
  if (data.byteLength > COURSE_LIMITS.uploadBytes) throw new CourseImportError(TOO_BIG);
  const read: ReadRange = (start, length) => data.subarray(start, start + length);
  const all = await listZip(read, data.byteLength);
  const entries = all.filter((e) => isNeeded(e.name) && (e.method === 0 || e.method === 8));

  let total = 0;
  for (const e of entries) {
    total += e.size;
    if (e.size > COURSE_LIMITS.entryBytes || total > COURSE_LIMITS.totalBytes) throw new CourseImportError(TOO_BIG);
  }

  const files = new Map<string, Uint8Array>();
  for (const e of entries) {
    if (files.has(e.name)) continue;
    const start = await dataOffset(read, e);
    const raw = read(start, e.compressedSize) as Uint8Array;
    if (raw.byteLength !== e.compressedSize) throw new CourseImportError("That file looks damaged or cut short. Download the export from Canvas again, then try once more.");
    let content: Uint8Array;
    try {
      // One byte over the claimed size is an error, so it can't run on.
      content = e.method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: Math.max(1, e.size) });
    } catch {
      throw new CourseImportError("That file looks damaged. Download the export from Canvas again, then try once more.");
    }
    if (content.byteLength !== e.size) throw new CourseImportError("That file looks damaged. Download the export from Canvas again, then try once more.");
    files.set(e.name, content);
  }
  // A whole export (not slimmed by the browser) lists its own files' sizes.
  if (!files.has(SIZES_FILE)) files.set(SIZES_FILE, new TextEncoder().encode(JSON.stringify(fileSizes(all))));
  return files;
}
