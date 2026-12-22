// Practice and assessment instructions use the Full editor level
// (docs/resources-design.md §1). The database keeps them to 20,000
// characters (reviews_instructions_length and the assessments column check),
// which is plenty: embeds and math are stored as short data, not frames.

import { richToPlain } from "@/lib/rich-text-levels";

export const INSTRUCTIONS_MAX_LENGTH = 20_000;

/** Whether saved instructions show anything (text, a picture, math, an embed or a file). */
export function instructionsHasContent(html: string): boolean {
  return richToPlain(html, "full").trim() !== "" || /<img |data-math|data-embed|data-file/.test(html);
}
