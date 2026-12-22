// Shrinking a picture in the browser before it's uploaded
// (docs/number-and-picture-questions-design.md, "Teacher"): PNG, JPEG, GIF
// (its first frame) or WebP up to 10 MB in; out comes WebP (JPEG where the
// browser can't write WebP), longest side at most 1600 px, aiming under
// 300 KB. SVG is refused: it can carry scripts.

export const PICTURE_IN_MAX = 10 * 1024 * 1024;
/** The bucket refuses anything bigger. */
export const PICTURE_OUT_MAX = 2 * 1024 * 1024;
const LONGEST = 1600;
const AIM = 300 * 1024;
const TAKES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

export type ShrunkPicture = { blob: Blob; type: "image/webp" | "image/jpeg"; ext: "webp" | "jpg"; width: number; height: number };

export class PictureError extends Error {}

/** What's wrong with a file before reading it, or null. */
export function pictureFileProblem(file: { type: string; name: string; size: number }): string | null {
  if (file.type === "image/svg+xml" || /\.svg$/i.test(file.name)) return "STEMwise can't use SVG pictures. Save it as PNG and try again.";
  if (!TAKES.includes(file.type)) return "That isn't a picture STEMwise can use. Use a PNG, JPEG, GIF or WebP file.";
  if (file.size > PICTURE_IN_MAX) return "That picture is larger than 10 MB. Save a smaller copy and try again.";
  return null;
}

/** The size to draw at: the longest side at most `longest`, never larger than it was. */
export function fitSize(width: number, height: number, longest = LONGEST): { width: number; height: number } {
  const scale = Math.min(1, longest / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

export async function shrinkPicture(file: File): Promise<ShrunkPicture> {
  const problem = pictureFileProblem(file);
  if (problem) throw new PictureError(problem);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new PictureError("That picture couldn't be opened. Save it as PNG or JPEG and try again.");
  }
  let longest = LONGEST;
  try {
    for (let round = 0; round < 4; round++) {
      const size = fitSize(bitmap.width, bitmap.height, longest);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new PictureError("That picture couldn't be opened. Try again.");
      // JPEG has no see-through parts: give them white, as on paper.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size.width, size.height);
      ctx.drawImage(bitmap, 0, 0, size.width, size.height);
      for (const quality of [0.82, 0.7, 0.55]) {
        let blob = await toBlob(canvas, "image/webp", quality);
        let type: ShrunkPicture["type"] = "image/webp";
        if (!blob || blob.type !== "image/webp") {
          // Older Safari writes PNG when asked for WebP.
          blob = await toBlob(canvas, "image/jpeg", quality);
          type = "image/jpeg";
        }
        if (!blob) throw new PictureError("That picture couldn't be opened. Try again.");
        if (blob.size <= AIM || (quality === 0.55 && round === 3 && blob.size <= PICTURE_OUT_MAX)) {
          return { blob, type, ext: type === "image/webp" ? "webp" : "jpg", ...size };
        }
      }
      longest = Math.round(longest * 0.75);
    }
  } finally {
    bitmap.close();
  }
  throw new PictureError("That picture is too detailed to shrink. Crop it or save a smaller copy and try again.");
}
