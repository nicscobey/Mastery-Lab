import Link from "next/link";
import { FileView } from "@/app/ui/file-view";
import { GoogleFrame } from "@/app/ui/google-frame";
import { copyUrl, googleKind, pdfUrl, readUrl } from "@/lib/notes";
import type { NotesPageToRead } from "@/lib/notes-data";

// Notes as a student or an observer reads them (docs/notes-design.md): the
// student page, and the finished one beside it once it's been given.

const NAME = { slides: "Slides", student: "Student page", finished: "Finished notes" } as const;

export function NotesReader({
  title,
  pages,
  show,
  hrefOf,
  canCopy = false,
}: {
  title: string;
  /** What this reader may open. */
  pages: NotesPageToRead[];
  /** The part asked for in the address. */
  show: string | null;
  hrefOf: (part: "student" | "finished") => string;
  /** A student can type in a copy of their own. */
  canCopy?: boolean;
}) {
  const page = pages.find((p) => p.part === (show === "finished" ? "finished" : "student")) ?? pages[0];
  if (!page) return <p className="empty-state px-5 py-6 text-sm">There’s nothing to open here yet. Your teacher gives this out later.</p>;
  const { google, file } = page;
  const copy = google && canCopy && page.part === "student" ? copyUrl(google) : null;
  const pdf = google && pdfUrl(google);
  const label = `${title}: ${NAME[page.part].toLowerCase()}`;
  const away = <span className="sr-only"> (opens in a new tab)</span>;
  return (
    <div className="space-y-4" data-testid="notes-reader" data-part={page.part}>
      {pages.length > 1 && (
        <nav aria-label="Pages" className="segments" data-way="same">
          {pages.map((p) => (
            <Link key={p.part} href={hrefOf(p.part === "finished" ? "finished" : "student")} className="segment" aria-current={p.part === page.part ? "page" : undefined}>
              {NAME[p.part]}
            </Link>
          ))}
        </nav>
      )}
      {google ? (
        <>
          <div className="flex flex-wrap gap-3">
            {copy && (
              <a href={copy} target="_blank" rel="noopener noreferrer" className="btn btn-main" data-testid="notes-copy">
                Make my own copy{away}
              </a>
            )}
            {pdf && (
              <a href={pdf} target="_blank" rel="noopener noreferrer" className="btn btn-plain" data-testid="notes-pdf">
                Download to print{away}
              </a>
            )}
            <a href={readUrl(google)} target="_blank" rel="noopener noreferrer" className="btn btn-plain" data-testid="notes-open">
              Open in {googleKind(google)}
              {away}
            </a>
          </div>
          <GoogleFrame google={google} title={label} className="h-[75vh] w-full rounded-lg border border-slate-200 bg-white" />
          <p className="text-sm text-slate-600">
            {copy && "Your own copy opens in Google and saves in your Google Drive, not in STEMwise. "}
            If the page above is blank or asks you to sign in, use “Open in {googleKind(google)}”.
          </p>
        </>
      ) : (
        <FileView title={label} file={file ?? { mime: "", url: null, downloadUrl: null }} />
      )}
    </div>
  );
}
