// The math renderer for rich text (docs/resources-design.md §1): KaTeX with
// mhchem, so chemistry (\ce{H2O}) works too. Never throws: LaTeX that can't be
// drawn comes back null, and the caller shows it as text.

import katex from "katex";
import "katex/contrib/mhchem";
import type { MathRenderer } from "@/lib/rich-render";

export const MATH_MAX_LENGTH = 2_000;

export const renderMath: MathRenderer = (tex, display) => {
  if (!tex.trim() || tex.length > MATH_MAX_LENGTH) return null;
  try {
    return katex.renderToString(tex, {
      displayMode: display,
      throwOnError: true,
      // Nothing the LaTeX says can add links, styles or raw HTML.
      trust: false,
      strict: "ignore",
      maxSize: 20,
      maxExpand: 200,
      output: "htmlAndMathml",
    });
  } catch {
    return null;
  }
};

/** Why LaTeX can't be drawn, in plain words (null when it can). */
export function mathProblem(tex: string): string | null {
  if (!tex.trim()) return "Type the math first.";
  if (tex.length > MATH_MAX_LENGTH) return `Math can be at most ${MATH_MAX_LENGTH.toLocaleString()} characters.`;
  try {
    katex.renderToString(tex, { throwOnError: true, trust: false, strict: "ignore", maxSize: 20, maxExpand: 200 });
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message.replace(/^KaTeX parse error:\s*/, "") : "";
    return `This math can't be drawn yet: ${msg || "check the LaTeX"}.`;
  }
}
