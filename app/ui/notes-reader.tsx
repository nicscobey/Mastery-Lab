import Link from "next/link";
import { FileView } from "@/app/ui/file-view";
import { GoogleFrame } from "@/app/ui/google-frame";
import { Handout } from "@/app/ui/handout";
import { HandoutToRead } from "@/app/ui/handout-to-read";
import { WriteOnHandout } from "@/app/ui/write-on-handout";
import { NotesVideos } from "@/app/ui/notes-videos";
import { copyUrl, googleKind, PARTS, pdfUrl, readUrl, type NotesVideo, type PartName } from "@/lib/notes";
import { emptyHandout, type Writing } from "@/lib/made-notes";
import type { NotesPageToRead } from "@/lib/notes-data";
import { printNotesPath } from "@/lib/paths";

// Notes as a student or an observer reads them (docs/notes-design.md): the
// handout, the answer key once it's been given, and their videos beside them.

const NAME = Object.fromEntries(PARTS.map((p) => [p.id, p.label])) as Record<PartName, string>;

export function NotesReader({
  noteId,
  title,
  pages,
  videos,
  show,
  hrefOf,
  canCopy = false,
  mine,
}: {
  noteId: string;
  title: string;
  /** What this reader may open. */
  pages: NotesPageToRead[];
  videos: NotesVideo[];
  /** The part asked for in the address. */
  show: string | null;
  hrefOf: (part: "student" | "finished") => string;
  /** A student can type in a copy of their own. */
  canCopy?: boolean;
  /** A student's own words on the handout, to go on with. */
  mine?: { me: string; writing: Writing };
}) {
  const page = pages.find((p) => p.part === (show === "finished" ? "finished" : "student")) ?? pages[0];
  if (!page && videos.length > 0) return <NotesVideos videos={videos} className="max-w-3xl" />;
  if (!page) return <p className="empty-state px-5 py-6 text-sm">There’s nothing to open here yet. Your teacher gives this out later.</p>;
  const { google, file } = page;
  const copy = google && canCopy && page.part === "student" ? copyUrl(google) : null;
  const pdf = google && pdfUrl(google);
  const label = `${title}: ${NAME[page.part].toLowerCase()}`;
  const away = <span className="sr-only"> (opens in a new tab)</span>;
  const reading = (
    // Its own key: otherwise the one frame goes from page to page, showing the last one meanwhile and adding stops to Back.
    <div key={page.part} className="min-w-0 space-y-4" data-testid="notes-reader" data-part={page.part}>
      <div className="flex flex-wrap items-center gap-3 empty:hidden">
        {pages.length > 1 && (
          <nav aria-label="Pages" className="segments" data-way="same">
            {pages.map((p) => (
              <Link key={p.part} href={hrefOf(p.part === "finished" ? "finished" : "student")} className="segment" aria-current={p.part === page.part ? "page" : undefined}>
                {NAME[p.part]}
              </Link>
            ))}
          </nav>
        )}
        {page.made && !emptyHandout(page.made.parts) && (
          <a href={printNotesPath(noteId, page.part === "finished" ? "finished" : "student")} target="_blank" rel="noopener noreferrer" className="btn btn-main" data-testid="notes-print">
            Print{away}
          </a>
        )}
      </div>
      {page.made ? (
        emptyHandout(page.made.parts) ? (
          <p className="empty-state px-5 py-6 text-sm">There’s nothing on this page yet. Your teacher is still making it.</p>
        ) : (
          <>
            {mine && page.part === "student" ? (
              <WriteOnHandout noteId={noteId} me={mine.me}>
                <HandoutToRead big="Fill it in">
                  <Handout title={title} parts={page.made.parts} files={page.made.files} answers={false} writing={mine.writing} typing />
                </HandoutToRead>
              </WriteOnHandout>
            ) : (
              <HandoutToRead big="Read it">
                <Handout title={title} parts={page.made.parts} files={page.made.files} answers={page.part === "finished"} />
              </HandoutToRead>
            )}
          </>
        )
      ) : google ? (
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
  if (videos.length === 0) return reading;
  // Beside the page on a computer, above it on a phone.
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1fr)_24rem]" data-wide>
      <NotesVideos videos={videos} answersFirst={page.part === "finished"} className="lg:order-2" />
      {reading}
    </div>
  );
}
