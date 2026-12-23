import "katex/dist/katex.min.css";
import { PrintNow } from "@/app/ui/print-now";
import { RichContent } from "@/app/ui/rich-content";
import { SyllabusBlocks } from "@/app/ui/syllabus-blocks";
import type { FileMap } from "@/lib/rich-render";
import type { Syllabus } from "@/lib/syllabus";

/** The syllabus to read: the teacher's text, then the filled-in blocks. Prints on its own. */
export function SyllabusRead({ name, syllabus, files }: { name: string; syllabus: Syllabus; files: FileMap }) {
  return (
    <article className="mx-auto max-w-3xl space-y-6" data-testid="syllabus-read">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="page-title">
          {name}: Syllabus
        </h1>
        <div className="print:hidden">
          <PrintNow label="Print or save as PDF" />
        </div>
      </div>
      <RichContent html={syllabus.html} files={files} className="print:hidden" testId="syllabus-text" />
      <RichContent html={syllabus.html} files={files} print className="hidden print:block" />
      <SyllabusBlocks s={syllabus} />
    </article>
  );
}
