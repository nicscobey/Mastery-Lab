import { sanitizeRichText } from "@/lib/rich-text";

// Showing rich text (instructions, later resources and the syllabus): the same
// look in the editor, the student's view and print. Sanitized again here, so
// whatever was stored, only the allowed tags reach the page.

export const richTextClass =
  "text-sm leading-6 text-slate-800 [&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-0.5 [&_a]:font-medium [&_a]:text-brand-700 [&_a]:underline [&_a]:underline-offset-2 [&_img]:my-2 [&_img]:inline-block [&_img]:h-auto [&_img]:max-w-full [&_img]:rounded [&_strong]:font-semibold print:text-black print:[&_a]:text-black";

export function RichText({ html, className = "", testId }: { html: string | null | undefined; className?: string; testId?: string }) {
  const safe = sanitizeRichText(html);
  if (!safe) return null;
  return <div className={`${richTextClass} ${className}`} data-testid={testId} dangerouslySetInnerHTML={{ __html: safe }} />;
}
