// Questions in rich text (docs/resources-design.md §1a, R1b). A question's
// text, choices and explanation keep their plain columns (prompt, body,
// explanation), which stay the source for pictures ([[picture:<id>]] lines),
// the freeze rule, the duplicate check on import and anything that wants
// words only. The rich version sits beside it (prompt_html, body_html,
// explanation_html) and is what students see when it's there. Nothing stored
// is rewritten: text written before R1b is shown as it always was, and turns
// into rich text the first time a teacher edits it.
//
// Pure: runs on the server and in the browser (unit tests: lib/test/question-rich.test.ts).

import { richToPlain, sanitizeRich, type RichLevel } from "@/lib/rich-text-levels";

const MARKER = /^\[\[picture:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]\]\r?$/;

const escapeText = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Rich text with the same words, line breaks and pictures as plain text (for the editor's first open). */
export function richFromPlain(text: string | null | undefined, level: RichLevel = "question"): string {
  if (!text || !text.trim()) return "";
  const out: string[] = [];
  let run: string[] = [];
  const flush = () => {
    // Blank lines split paragraphs; single line breaks stay as line breaks.
    const joined = run.join("\n").replace(/^\n+|\n+$/g, "");
    run = [];
    if (!joined.trim()) return;
    for (const para of joined.split(/\n\s*\n/)) {
      if (para.trim()) out.push(`<p>${para.split("\n").map(escapeText).join("<br>")}</p>`);
    }
  };
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const m = MARKER.exec(line);
    if (m) {
      flush();
      out.push(`<div data-picture="${m[1]}"></div>`);
    } else run.push(line);
  }
  flush();
  return sanitizeRich(out.join(""), level);
}

/** The plain version saved beside rich text: words, math as LaTeX, each picture as its own [[picture:<id>]] line. */
export function plainFromRich(html: string | null | undefined, level: RichLevel = "question"): string {
  return richToPlain(html, level);
}

/** For a choice: one line of words (pictures still on their own lines). */
export function choicePlainFromRich(html: string | null | undefined): string {
  return plainFromRich(html, "short")
    .split("\n")
    .map((l) => (MARKER.test(l) ? `\n${l}\n` : l))
    .join(" ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/** The ids of the question pictures in rich text, in order. */
export function richPictureIds(html: string | null | undefined): string[] {
  return [...(html ?? "").matchAll(/<div data-picture="([0-9a-f-]{36})"><\/div>/g)].map((m) => m[1]);
}

/** Whether rich text says anything (words, math, a picture, a table…). */
export const richHasContent = (html: string | null | undefined, level: RichLevel = "question") => {
  const safe = sanitizeRich(html, level);
  return safe !== "" && (richToPlain(safe, level).trim() !== "" || /data-picture|data-math|data-embed|<img /.test(safe));
};

/** What a student or a printout shows: the rich version if there is one, else the plain text as it always was. */
export type QuestionTextValue = { text: string; html?: string | null };

export type RichQuestion = {
  prompt: string;
  promptHtml: string;
  explanation: string;
  explanationHtml: string;
  /** Null when the form had no rich choices (a number question). */
  choices: string[] | null;
  choicesHtml: string[] | null;
  problem: string | null;
};

/** The rich fields the editor posts, sanitized, with the plain text worked out from them; null from an older form. */
export function readRichQuestion(formData: FormData): RichQuestion | null {
  const promptRaw = formData.get("prompt_html");
  if (typeof promptRaw !== "string") return null;
  const promptHtml = sanitizeRich(promptRaw, "question");
  const explanationHtml = sanitizeRich(String(formData.get("explanation_html") ?? ""), "question");
  const choicesRaw = formData.getAll("choice_html").map((c) => String(c));
  const choicesHtml = choicesRaw.length ? choicesRaw.map((c) => sanitizeRich(c, "short")) : null;
  let problem: string | null = null;
  if (promptHtml.length > 50_000) problem = "This question is too long to save. Shorten it, or split it into two questions.";
  else if (explanationHtml.length > 50_000) problem = "The explanation is too long to save. Shorten it.";
  else if (choicesHtml?.some((c) => c.length > 5000)) problem = "An answer choice is too long to save. Shorten it.";
  return {
    prompt: plainFromRich(promptHtml).trim(),
    promptHtml,
    explanation: plainFromRich(explanationHtml).trim(),
    explanationHtml,
    choices: choicesHtml ? choicesHtml.map((c) => choicePlainFromRich(c)) : null,
    choicesHtml,
    problem,
  };
}
