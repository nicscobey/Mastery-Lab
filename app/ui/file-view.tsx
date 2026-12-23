/**
 * A file in the browser's own viewer where it can show it (pictures, PDFs,
 * sound, video), with Open in a new tab and Download.
 */
export function FileView({ title, file }: { title: string; file: { mime: string; url: string | null; downloadUrl: string | null } }) {
  const { mime, url, downloadUrl } = file;
  return (
    <>
      <div className="flex flex-wrap gap-3">
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-main"
            data-testid="unit-file-open"
          >
            Open in a new tab
          </a>
        )}
        {downloadUrl && (
          <a
            href={downloadUrl}
            className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50"
            data-testid="unit-file-download"
          >
            Download
          </a>
        )}
      </div>

      {!url ? (
        <p
          role="alert"
          className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          This file can&rsquo;t be opened right now. Reload the page.
        </p>
      ) : mime.startsWith("image/") ? (
        // eslint-disable-next-line @next/next/no-img-element -- a signed link to the stored file, shown as it is
        <img
          src={url}
          alt={title}
          className="max-h-[75vh] max-w-full rounded-lg border border-slate-200"
          data-testid="unit-file-picture"
        />
      ) : mime === "application/pdf" ? (
        <iframe
          src={url}
          title={title}
          className="h-[75vh] w-full rounded-lg border border-slate-200"
          data-testid="unit-file-pdf"
        />
      ) : mime.startsWith("audio/") ? (
        <audio
          src={url}
          controls
          className="w-full"
          data-testid="unit-file-audio"
        />
      ) : mime.startsWith("video/") ? (
        <video
          src={url}
          controls
          className="max-h-[75vh] w-full rounded-lg bg-black"
          data-testid="unit-file-video"
        />
      ) : (
        <p className="text-sm text-slate-600" data-testid="unit-file-other">
          Your browser can&rsquo;t show this kind of file here. Download it to
          open it.
        </p>
      )}
    </>
  );
}
