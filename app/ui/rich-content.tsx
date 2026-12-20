import "katex/dist/katex.min.css";
import { renderMath } from "@/lib/katex-math";
import { renderRich } from "@/lib/rich-render";
import type { RichLevel } from "@/lib/rich-text-levels";

// Showing Question- and Full-level rich text (docs/resources-design.md §1):
// sanitized for the level, embeds drawn as sandboxed frames, math drawn by
// KaTeX. Works on the server and in the browser.

export function RichContent({ html, level = "full", className = "", testId }: { html: string | null | undefined; level?: RichLevel; className?: string; testId?: string }) {
  const out = renderRich(html, level, renderMath);
  if (!out) return null;
  return <div className={`rich-text ${className}`} data-testid={testId} dangerouslySetInnerHTML={{ __html: out }} />;
}
