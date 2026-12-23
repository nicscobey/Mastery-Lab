"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { GraderPage } from "@/app/ui/grader/grader-page";
import { COLOR_HEX, commentsInOrder, num, type Mark } from "@/lib/grader";
import { openPdf } from "@/lib/grader-pdf";
import { bakeFromUrl, DOWNLOAD_FAILED, safeFileName, saveFile } from "@/lib/hand-in/download";
import type { Feedback } from "@/lib/hand-in/feedback";

// What a student sees once their teacher shows scores
// (docs/review/grader-student-view.md): their work with the teacher's
// marks (read only), the rubric rows and note, and the numbered comments,
// each linked to its pin. Side by side on a wide screen; on a phone the
// work comes first and the comments below it.

const noop = () => {};

/** "8 / 10" */
export function scoreText(f: Feedback): string {
  return `${num(f.total)} / ${num(f.points)}`;
}

export function FeedbackView({
  feedback,
  versionId,
  version,
  pdfUrl,
  pageCount,
  title,
}: {
  feedback: Feedback;
  versionId: string;
  version: number;
  pdfUrl: string | null;
  pageCount: number;
  title: string;
}) {
  const pins = commentsInOrder(feedback.marks);
  const [selected, setSelected] = useState<string | null>(null);

  const goTo = (m: Mark) => {
    setSelected(m.id);
    const pin = document.getElementById(`pin-${m.id}`);
    if (pin) pin.scrollIntoView({ behavior: "smooth", block: "center" });
    else document.getElementById(`work-${versionId}-page-${m.page}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start" data-testid="feedback">
      <section aria-labelledby={`work-${versionId}`} className="min-w-0 space-y-2">
        <h3 id={`work-${versionId}`} className="text-sm font-semibold text-slate-900">
          Your work, with your teacher&rsquo;s marks
        </h3>
        {pdfUrl ? (
          <MarkedPdf versionId={versionId} url={pdfUrl} pageCount={pageCount} marks={feedback.marks} selectedId={selected} title={title} />
        ) : (
          <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">The PDF of your pages is still being made. Your teacher&rsquo;s comments are listed here.</p>
        )}
      </section>

      <aside className="space-y-4 lg:sticky lg:top-4" aria-label="Score and comments" data-testid="feedback-panel">
        {feedback.rubric.length > 0 && (
          <div className="table-box">
            <table className="site-table w-full text-sm" data-testid="feedback-rubric">
              <caption className="px-3 py-2 text-left text-sm font-semibold text-slate-900">Rubric</caption>
              <tbody>
                {feedback.rubric.map((r, i) => (
                  <tr key={i} data-testid="feedback-rubric-row">
                    <th scope="row" className="py-1.5 pr-2 text-left font-normal text-slate-800">
                      {r.title}
                    </th>
                    <td className="py-1.5 text-right whitespace-nowrap text-slate-900 tabular-nums">
                      {r.earned === null ? "—" : num(r.earned)} / {num(r.points)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {feedback.note.trim() && (
          <section aria-labelledby={`note-${versionId}`} className="space-y-1">
            <h3 id={`note-${versionId}`} className="text-sm font-semibold text-slate-900">
              Note from your teacher
            </h3>
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm whitespace-pre-wrap text-slate-800" data-testid="feedback-note">
              {feedback.note}
            </p>
          </section>
        )}

        <section aria-labelledby={`comments-${versionId}`} className="space-y-1">
          <h3 id={`comments-${versionId}`} className="text-sm font-semibold text-slate-900" data-testid="feedback-comments-heading">
            Comments on your work ({pins.length})
          </h3>
          {pins.length === 0 ? (
            <p className="text-sm text-slate-600">No comments.</p>
          ) : (
            <ol className="space-y-1" data-testid="feedback-comments">
              {pins.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-600 ${m.id === selected ? "bg-amber-50" : ""}`}
                    onClick={() => goTo(m)}
                    aria-label={`Comment ${m.number}, page ${m.page}: ${m.body || "no words"}. Show it on the page.`}
                    data-testid="feedback-comment"
                  >
                    <span
                      className="flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                      style={{ backgroundColor: COLOR_HEX[m.color] }}
                      aria-hidden
                    >
                      {m.number}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs text-slate-500">Page {m.page}</span>
                      <span className="block whitespace-pre-wrap text-slate-800">{m.body || "(no words)"}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>

        {pdfUrl && <DownloadWithComments url={pdfUrl} marks={feedback.marks} title={title} version={version} feedback={feedback} />}
      </aside>
    </div>
  );
}

function DownloadWithComments({ url, marks, title, version, feedback }: { url: string; marks: Mark[]; title: string; version: number; feedback: Feedback }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <button
        type="button"
        className={secondaryButtonClass}
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError(null);
          bakeFromUrl(url, marks, {
            title,
            studentName: null,
            version,
            score: { total: feedback.total, points: feedback.points, rubric: feedback.rubric },
            note: feedback.note,
          }).then(
            (bytes) => {
              saveFile(bytes, `${safeFileName(`${title} - with comments`)}.pdf`, "application/pdf");
              setBusy(false);
            },
            () => {
              setError(DOWNLOAD_FAILED);
              setBusy(false);
            },
          );
        }}
        data-testid="download-with-comments"
      >
        {busy ? "Preparing…" : "Download with comments"}
      </button>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/** The PDF's pages, each with the marks over it, read only. */
function MarkedPdf({
  versionId,
  url,
  pageCount,
  marks,
  selectedId,
  title,
}: {
  versionId: string;
  url: string;
  pageCount: number;
  marks: Mark[];
  selectedId: string | null;
  title: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [pages, setPages] = useState(pageCount);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(200, Math.floor(el.clientWidth)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let live = true;
    openPdf(`student:${versionId}`, url).then(
      (d) => {
        if (!live) return;
        setDoc(d);
        setPages(d.numPages);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [versionId, url]);

  return (
    <div ref={box} className="space-y-3" role="document" aria-label={`${title}, ${pages} ${pages === 1 ? "page" : "pages"}, with marks`} data-testid="feedback-work">
      {failed && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          Your work didn&rsquo;t load. Check your connection, then reload the page.
        </p>
      )}
      {width > 0 &&
        Array.from({ length: pages }, (_, i) => {
          const n = i + 1;
          return (
            <section key={n} id={`work-${versionId}-page-${n}`} aria-label={`Page ${n}`} className="space-y-1">
              <p className="text-xs text-slate-600">Page {n}</p>
              <GraderPage
                number={n}
                docKey={`student:${versionId}`}
                doc={doc}
                imageUrl={null}
                width={width}
                rotation={0}
                marks={marks.filter((m) => m.page === n)}
                tool="select"
                color="red"
                selectedId={selectedId}
                readOnly
                eager={n === 1}
                onCreate={noop}
                onSelect={noop}
                onMove={noop}
              />
            </section>
          );
        })}
    </div>
  );
}
