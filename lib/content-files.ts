// Files stored in STEMwise (docs/resources-design.md §3, R2): what can be
// uploaded. The bucket checks the same list and the 100 MB limit
// (migration 20270124120000_mastery_lab_content_files.sql).
//
// Pure: runs in the browser and in tests (lib/test/content-files.test.ts).

export const FILE_MAX_BYTES = 100 * 1024 * 1024;
export const STORAGE_LIMIT_BYTES = 10 * 1024 * 1024 * 1024;

/** File endings and the type each is stored as (browsers sometimes give no type). */
const BY_ENDING: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
  txt: "text/plain",
  csv: "text/csv",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  zip: "application/zip",
};

const ALLOWED = new Set([...Object.values(BY_ENDING), "audio/x-wav", "audio/webm", "application/x-zip-compressed"]);

/** The type to store a file as, or null when STEMwise doesn't take it. */
export function storedType(file: { type: string; name: string }): string | null {
  const ending = /\.([a-z0-9]{1,5})$/i.exec(file.name)?.[1]?.toLowerCase();
  if (file.type && ALLOWED.has(file.type)) return file.type;
  if (!file.type || file.type === "application/octet-stream") return ending ? (BY_ENDING[ending] ?? null) : null;
  return null;
}

/** A picture STEMwise shrinks and shows in the page (not just a file to download). */
export const isPictureType = (type: string | null) => type === "image/png" || type === "image/jpeg" || type === "image/gif" || type === "image/webp";

/** What's wrong with a file before uploading it, or null. */
export function fileUploadProblem(file: { type: string; name: string; size: number }): string | null {
  if (/\.(svg|html?|xhtml|js|exe|bat|cmd|sh|msi|dmg|app)$/i.test(file.name) || /svg|html|javascript/.test(file.type)) {
    return "STEMwise can't store that kind of file. Use a PDF, an Office or Google file saved as one, a picture, audio, video, text or a zip.";
  }
  if (!storedType(file)) return "STEMwise can't store that kind of file. Use a PDF, an Office or Google file saved as one, a picture, audio, video, text or a zip.";
  if (file.size === 0) return "That file is empty. Choose it again.";
  if (file.size > FILE_MAX_BYTES) return "That file is larger than 100 MB. Make it smaller (or put it on Drive and link to it) and try again.";
  return null;
}

/** "2.1 GB of 10 GB used". */
export function storageText(used: number, limit: number = STORAGE_LIMIT_BYTES): string {
  const gb = (n: number) => n / (1024 * 1024 * 1024);
  const mb = (n: number) => n / (1024 * 1024);
  const usedText = used >= 1024 * 1024 * 1024 ? `${gb(used).toFixed(1)} GB` : used >= 1024 * 1024 ? `${mb(used).toFixed(1)} MB` : used > 0 ? "under 1 MB" : "nothing";
  return `${usedText} of ${Math.round(gb(limit))} GB used`;
}

/** The hash a file is stored under: hex SHA-256 of its bytes. */
export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
