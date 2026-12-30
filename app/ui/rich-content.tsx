import "katex/dist/katex.min.css";
import { renderMath } from "@/lib/katex-math";
import { renderRich, type FileMap, type PictureOptions } from "@/lib/rich-render";
import type { RichLevel } from "@/lib/rich-text-levels";

// Showing Question- and Full-level rich text (docs/resources-design.md §1):
// sanitized for the level, embeds drawn as sandboxed frames, math drawn by
// KaTeX. Works on the server and in the browser.

export function RichContent({
  html,
  level = "full",
  className = "",
  testId,
  files,
  print = false,
  fill,
  open,
}: {
  html: string | null | undefined;
  level?: RichLevel;
  className?: string;
  testId?: string;
  /** Links to the stored files and pictures in it (lib/content-files-data.ts). */
  files?: FileMap;
  print?: boolean;
  /** Notes' lines to fill in, drawn another way. */
  fill?: PictureOptions["fill"];
  /** Notes' words to fill in are open, on a slide. */
  open?: boolean;
}) {
  const out = renderRich(html, level, renderMath, { files, print, fill, open });
  if (!out) return null;
  return <div className={`rich-text ${className}`} data-testid={testId} dangerouslySetInnerHTML={{ __html: out }} />;
}
