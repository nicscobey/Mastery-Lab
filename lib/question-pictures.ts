// Pictures in questions (docs/number-and-picture-questions-design.md, Part 2).
// The text of a question, a choice or an explanation holds a marker line,
// [[picture:<id>]], where a picture goes; the picture itself is a
// question_pictures row (its file, size and description). This module reads
// the markers; it runs on the server and in the browser.

/** A picture as a page draws it: a short-lived link to its file, its size and its description. */
export type ShownPicture = { url: string | null; width: number; height: number; alt: string };

/** One question's pictures, by picture id. */
export type PictureMap = Record<string, ShownPicture>;

/** A picture as the editor keeps it until the question is saved. */
export type EditorPicture = { id: string; path: string; width: number; height: number; alt: string; url: string | null };

const MARKER = /^\[\[picture:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]\]\r?$/;

export const pictureMarker = (id: string) => `[[picture:${id}]]`;

/** Text and pictures in order: a run of text, or a picture's id. */
export type TextPart = { kind: "text"; text: string } | { kind: "picture"; id: string };

export function textParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let run: string[] = [];
  const flush = () => {
    const t = run.join("\n").replace(/^\n+|\n+$/g, "");
    if (t.trim()) parts.push({ kind: "text", text: t });
    run = [];
  };
  for (const line of text.split("\n")) {
    const m = MARKER.exec(line);
    if (m) {
      flush();
      parts.push({ kind: "picture", id: m[1] });
    } else {
      run.push(line);
    }
  }
  flush();
  return parts;
}

/** The ids of the pictures in a text, in order. */
export const pictureIds = (text: string | null | undefined): string[] =>
  textParts(text ?? "").flatMap((p) => (p.kind === "picture" ? [p.id] : []));

export const hasPictures = (text: string | null | undefined) => pictureIds(text).length > 0;

/** The text for places that show words only (lists, exports): each picture becomes "(picture)". */
export function plainText(text: string): string {
  return textParts(text)
    .map((p) => (p.kind === "text" ? p.text : "(picture)"))
    .join("\n");
}

/** Every picture id in a question's texts (prompt, choices, explanation). */
export const questionPictureIds = (texts: (string | null | undefined)[]) => texts.flatMap((t) => pictureIds(t));

/** How many of a question's pictures have no description (students using a screen reader hear nothing for them). */
export const undescribedCount = (pictures: PictureMap): number => Object.values(pictures).filter((p) => !p.alt.trim()).length;
