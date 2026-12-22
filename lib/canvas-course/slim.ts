// Runs in the browser: makes a small copy of a course export with only the
// files the import reads. The export's pictures, videos and documents never
// leave the teacher's computer, and a 150 MB file becomes 1 or 2 MB to upload.
// Files are copied still compressed, so nothing is unpacked here.

import { COURSE_LIMITS, CourseImportError } from "./limits";
import { dataOffset, fileSizes, isNeeded, listZip, SIZES_FILE, type ReadRange } from "./zip-directory";

const u16 = (v: DataView, o: number, n: number) => v.setUint16(o, n, true);
const u32 = (v: DataView, o: number, n: number) => v.setUint32(o, n, true);

export async function slimCourseExport(file: Blob): Promise<Blob> {
  if (file.size > COURSE_LIMITS.exportBytes) {
    throw new CourseImportError("That export is larger than 4 GB, which is too big to import.");
  }
  const read: ReadRange = async (start, length) => new Uint8Array(await file.slice(start, start + length).arrayBuffer());
  const all = await listZip(read, file.size);
  const needed = all.filter((e) => e.name !== SIZES_FILE && isNeeded(e.name) && (e.method === 0 || e.method === 8));
  if (!needed.some((e) => e.name === "imsmanifest.xml")) {
    throw new CourseImportError(
      "That file isn't a Canvas course export. In Canvas, open your course's Settings, choose Export Course Content, then Course.",
    );
  }
  if (needed.reduce((n, e) => n + e.compressedSize, 0) > COURSE_LIMITS.uploadBytes) {
    throw new CourseImportError("That course has more questions and settings than STEMwise can import at once.");
  }

  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let at = 0;
  let directorySize = 0;
  // The sizes of the files that stay behind (R5), stored as it is.
  const sizes = encoder.encode(JSON.stringify(fileSizes(all)));
  const extra = { name: SIZES_FILE, method: 0, crc: crc32(sizes), compressedSize: sizes.byteLength, size: sizes.byteLength };
  for (const e of [...needed, extra]) {
    const name = encoder.encode(e.name);
    const start = e === extra ? 0 : await dataOffset(read, e as (typeof needed)[number]);
    const body: Blob = e === extra ? new Blob([sizes]) : file.slice(start, start + e.compressedSize);
    const local = new Uint8Array(30 + name.byteLength);
    const l = new DataView(local.buffer);
    u32(l, 0, 0x04034b50);
    u16(l, 4, 20);
    u16(l, 6, 0x0800); // UTF-8 names
    u16(l, 8, e.method);
    u32(l, 14, e.crc);
    u32(l, 18, e.compressedSize);
    u32(l, 22, e.size);
    u16(l, 26, name.byteLength);
    local.set(name, 30);

    const central = new Uint8Array(46 + name.byteLength);
    const c = new DataView(central.buffer);
    u32(c, 0, 0x02014b50);
    u16(c, 4, 20);
    u16(c, 6, 20);
    u16(c, 8, 0x0800);
    u16(c, 10, e.method);
    u32(c, 16, e.crc);
    u32(c, 20, e.compressedSize);
    u32(c, 24, e.size);
    u16(c, 28, name.byteLength);
    u32(c, 42, at);
    central.set(name, 46);

    parts.push(local, body);
    directory.push(central);
    at += local.byteLength + e.compressedSize;
    directorySize += central.byteLength;
  }
  const end = new Uint8Array(22);
  const v = new DataView(end.buffer);
  u32(v, 0, 0x06054b50);
  u16(v, 8, needed.length + 1);
  u16(v, 10, needed.length + 1);
  u32(v, 12, directorySize);
  u32(v, 16, at);
  return new Blob([...parts, ...directory, end], { type: "application/zip" });
}

let table: Uint32Array | null = null;
/** The zip's checksum (CRC-32), for the one file this adds. */
function crc32(bytes: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const b of bytes) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
