// Minimal ZIP reader for Canvas exports.
//
// Why not fflate's unzipSync: Canvas writes every entry with ZIP64 size
// fields (sizes 0xFFFFFFFF plus a ZIP64 "extra" record) even in small
// archives. fflate only honours those records in archives that also have a
// ZIP64 end-of-central-directory, so it takes 0xFFFFFFFF as the real size
// and tries to allocate 4 GB per file, which fails in browsers. This reader
// follows the ZIP spec (APPNOTE 4.5.3) for the central directory and uses
// fflate only to inflate the selected entries.

import { inflateSync } from "fflate";

export type ZipEntryFilter = (name: string, uncompressedSize: number) => boolean;

const MAX32 = 0xffffffff;
const MAX16 = 0xffff;

export class ZipError extends Error {}

/** Returns the selected entries' contents, keyed by path. */
export function readZip(data: Uint8Array, filter: ZipEntryFilter): Record<string, Uint8Array> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u16 = (o: number) => view.getUint16(o, true);
  const u32 = (o: number) => view.getUint32(o, true);
  const u64 = (o: number) => Number(view.getBigUint64(o, true));
  const inRange = (o: number, len: number) => o >= 0 && o + len <= data.byteLength;

  // End of central directory: the last "PK\x05\x06" within the final 64 KB + 22 bytes.
  let eocd = -1;
  for (let o = data.byteLength - 22; o >= Math.max(0, data.byteLength - 22 - MAX16); o -= 1) {
    if (u32(o) === 0x06054b50) {
      eocd = o;
      break;
    }
  }
  if (eocd < 0) throw new ZipError("not a zip file");

  let count = u16(eocd + 10);
  let cdOffset = u32(eocd + 16);
  if (count === MAX16 || cdOffset === MAX32) {
    // ZIP64 end of central directory, found through its locator.
    const locator = eocd - 20;
    if (!inRange(locator, 20) || u32(locator) !== 0x07064b50) throw new ZipError("bad zip64 locator");
    const z64 = u64(locator + 8);
    if (!inRange(z64, 56) || u32(z64) !== 0x06064b50) throw new ZipError("bad zip64 directory");
    count = u64(z64 + 32);
    cdOffset = u64(z64 + 48);
  }

  const decoder = new TextDecoder();
  const out: Record<string, Uint8Array> = {};
  let p = cdOffset;
  for (let i = 0; i < count; i += 1) {
    if (!inRange(p, 46) || u32(p) !== 0x02014b50) throw new ZipError("bad central directory");
    const flags = u16(p + 8);
    const method = u16(p + 10);
    let compressedSize = u32(p + 20);
    let size = u32(p + 24);
    const nameLength = u16(p + 28);
    const extraLength = u16(p + 30);
    const commentLength = u16(p + 32);
    let localOffset = u32(p + 42);
    if (!inRange(p + 46, nameLength + extraLength)) throw new ZipError("bad central directory");
    const name = decoder.decode(data.subarray(p + 46, p + 46 + nameLength));

    // ZIP64 extended information (header id 0x0001): only the fields whose
    // 32-bit value is 0xFFFFFFFF are present, in this order.
    let e = p + 46 + nameLength;
    const extraEnd = e + extraLength;
    while (e + 4 <= extraEnd) {
      const id = u16(e);
      const len = u16(e + 2);
      if (id === 0x0001) {
        let f = e + 4;
        if (size === MAX32 && f + 8 <= e + 4 + len) { size = u64(f); f += 8; }
        if (compressedSize === MAX32 && f + 8 <= e + 4 + len) { compressedSize = u64(f); f += 8; }
        if (localOffset === MAX32 && f + 8 <= e + 4 + len) { localOffset = u64(f); f += 8; }
      }
      e += 4 + len;
    }
    p = extraEnd + commentLength;

    const encrypted = (flags & 1) !== 0;
    if (name.endsWith("/") || encrypted || (method !== 0 && method !== 8)) continue;
    if (!filter(name, size)) continue;

    if (!inRange(localOffset, 30) || u32(localOffset) !== 0x04034b50) throw new ZipError("bad local header");
    const start = localOffset + 30 + u16(localOffset + 26) + u16(localOffset + 28);
    if (!inRange(start, compressedSize)) throw new ZipError("truncated entry");
    const raw = data.subarray(start, start + compressedSize);
    const content = method === 0 ? raw.slice() : inflateSync(raw, { out: new Uint8Array(size) });
    if (content.byteLength !== size) throw new ZipError("size mismatch");
    out[name] = content;
  }
  return out;
}
