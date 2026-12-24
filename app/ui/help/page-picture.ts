import { shrinkPicture, type ShrunkPicture } from "@/lib/picture-shrink";

// The picture that can go with a message: what's on the screen now, without
// the menu or Help itself. It's drawn from the page, so the browser asks for
// no permission and it works on phones. Boxes put over it are drawn into the
// picture before it leaves the computer.

/** A box over part of the picture, in hundredths of its width and height. */
export type CoverBox = { x: number; y: number; w: number; h: number };

const TOO_LONG = 15_000;
/** Not in the picture: the menu, Help, and anything that floats over the page. */
const LEFT_OUT = ".app-nav, [data-help], [data-testid='toast']";

export async function pictureOfPage(): Promise<File> {
  const { toBlob } = await import("html-to-image");
  const width = document.documentElement.clientWidth;
  const height = window.innerHeight;
  const drawn = toBlob(document.body, {
    width,
    height,
    pixelRatio: Math.min(2, Math.max(1, 1400 / width)),
    backgroundColor: "#fff",
    filter: (node) => !(node instanceof Element && node.matches(LEFT_OUT)),
    // The part of the page that's on the screen.
    style: { margin: "0", width: `${width}px`, height: `${document.documentElement.scrollHeight}px`, transform: `translate(${-window.scrollX}px, ${-window.scrollY}px)`, transformOrigin: "0 0" },
  });
  const blob = await Promise.race([drawn, new Promise<null>((done) => setTimeout(() => done(null), TOO_LONG))]);
  if (!blob) throw new Error("no picture");
  return new File([blob], "page.png", { type: "image/png" });
}

/** The picture as it's sent: the boxes drawn in, and small enough. */
export async function finishedPicture(file: File, boxes: CoverBox[]): Promise<ShrunkPicture> {
  if (boxes.length === 0) return shrinkPicture(file);
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  ctx.fillStyle = "#141a22";
  for (const b of boxes) ctx.fillRect((b.x / 100) * canvas.width, (b.y / 100) * canvas.height, (b.w / 100) * canvas.width, (b.h / 100) * canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("no picture");
  return shrinkPicture(new File([blob], "page.png", { type: "image/png" }));
}
