// An answer choice holds one picture. A Canvas choice made of several, with a
// few words between them ("[flask] and [beaker]"), comes over as one picture
// with them side by side. Until the browser draws it, its file name lists the
// pieces: a file, the words, a file… "<" can't be in a file name.

const BETWEEN = "<+>";

export type JoinedPiece = { kind: "file"; name: string } | { kind: "words"; text: string };

export const joinedName = (pieces: JoinedPiece[]) => pieces.map((p) => (p.kind === "file" ? p.name : `<${p.text.replace(/[<>\s]+/g, " ").trim()}`)).join(BETWEEN);

/** The pieces of a joined picture; null for an ordinary file name. */
export function joinedPieces(name: string): JoinedPiece[] | null {
  if (!name.includes(BETWEEN)) return null;
  return name.split(BETWEEN).map((p) => (p.startsWith("<") ? { kind: "words", text: p.slice(1) } : { kind: "file", name: p }));
}

/** The export's own files a picture is made of. */
export const filesOf = (name: string): string[] => joinedPieces(name)?.flatMap((p) => (p.kind === "file" ? [p.name] : [])) ?? [name];

/** Draws the pieces in a row, on white, all as tall as the tallest picture. Browser only. */
export async function drawJoined(pieces: (Blob | string)[]): Promise<File> {
  const pictures = new Map<Blob, ImageBitmap>();
  try {
    for (const p of pieces) if (typeof p !== "string") pictures.set(p, await createImageBitmap(p));
    const tall = Math.min(800, Math.max(...[...pictures.values()].map((b) => b.height)));
    const gap = Math.round(tall * 0.08);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    const font = `${Math.max(12, Math.round(tall * 0.16))}px system-ui, sans-serif`;
    ctx.font = font;
    const widths = pieces.map((p) => {
      if (typeof p === "string") return Math.ceil(ctx.measureText(p).width);
      const b = pictures.get(p)!;
      return Math.max(1, Math.round((b.width * tall) / b.height));
    });
    canvas.width = widths.reduce((a, b) => a + b, 0) + gap * (pieces.length + 1);
    canvas.height = tall + gap * 2;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#0f172a";
    ctx.font = font; // Sizing a canvas clears its settings.
    ctx.textBaseline = "middle";
    let x = gap;
    pieces.forEach((p, i) => {
      if (typeof p === "string") ctx.fillText(p, x, canvas.height / 2);
      else ctx.drawImage(pictures.get(p)!, x, gap, widths[i], tall);
      x += widths[i] + gap;
    });
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    if (!blob) throw new Error("no picture");
    return new File([blob], "joined.png", { type: "image/png" });
  } finally {
    pictures.forEach((b) => b.close());
  }
}
