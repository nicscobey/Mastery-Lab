"use client";

import { useEffect, useRef, useState } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { CropChoice } from "@/app/ui/hand-in/crop-choice";
import { claimPhonePages, dropPhonePage, PhonePanel, type PhonePage } from "@/app/ui/hand-in/phone-panel";
import { Webcam } from "@/app/ui/hand-in/webcam";
import { MAX_ANSWER_PAGES as MAX, minutesLeft, questionsText, type AnswerPage, type PaperPhotosInfo } from "@/lib/answer-files";
import { addAnswerPage, discardAnswerFiles, getMyAnswerFiles, removeAnswerPage } from "@/lib/answer-files-actions";
import { isImageFile, isPdfFile, PageFileError, prepareImage, preparePdf } from "@/lib/hand-in/image";
import { ACCEPT, fileKindsText, MAX_FILE_BYTES, type FileType, type Sharpness } from "@/lib/hand-in/settings";
import { pageProblem, problemText, RETAKE_TIP } from "@/lib/hand-in/sharpness";
import { upload } from "@/lib/hand-in/upload";
import { isOldWordFile, isWordFile, prepareWord, WORD_TYPE } from "@/lib/hand-in/word";
import { plainText } from "@/lib/question-pictures";

// A student's files in a quiz or test (docs/review/question-types.md, part
// 6): the answer to a question that takes a file, and after submitting, the
// photos of answers written on paper. Each page is handed in as it's added.

type Card = {
  key: string;
  id: string | null;
  state: "preparing" | "uploading" | "saved" | "error";
  error?: string;
  /** Blurry or dark: it isn't sent. */
  retake?: boolean;
  thumbUrl: string | null;
  word?: string | null;
};
type Source = "file" | "camera" | "phone";
type Ready = { kind: "image" | "pdf"; main: Blob; thumb: Blob; width: number | null; height: number | null };

const saved = (p: AnswerPage): Card => ({ key: p.id, id: p.id, state: "saved", thumbUrl: p.thumbUrl, word: p.original?.name });
const uuid = () => crypto.randomUUID();
const NOT_SENT = "That page didn't upload. Check your connection, then add it again.";

/** The pages so far, and adding to them: one at a time, in order. */
function usePages({ attemptId, questionId, folder, first, check, onCount, onBusy }: {
  attemptId: string;
  questionId: string | null;
  folder: string;
  first: AnswerPage[];
  /** Photos are checked for blur and light, at this level. */
  check: Sharpness;
  onCount?: (n: number) => void;
  onBusy?: (busy: boolean) => void;
}) {
  const [cards, setCards] = useState<Card[]>(() => first.map(saved));
  const [note, setNote] = useState<string | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const urls = useRef<string[]>([]);
  useEffect(() => {
    const made = urls.current;
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, []);
  const busy = cards.some((c) => c.state === "preparing" || c.state === "uploading");
  const count = cards.filter((c) => c.state === "saved").length;
  const tell = useRef({ onCount, onBusy });
  useEffect(() => {
    tell.current = { onCount, onBusy };
  });
  const told = useRef(count);
  useEffect(() => {
    if (told.current === count) return;
    told.current = count;
    tell.current.onCount?.(count);
  }, [count]);
  useEffect(() => {
    if (!busy) return;
    const report = tell.current.onBusy;
    report?.(true);
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => {
      report?.(false);
      window.removeEventListener("beforeunload", warn);
    };
  }, [busy]);

  const update = (key: string, change: Partial<Card>) => setCards((cs) => cs.map((c) => (c.key === key ? { ...c, ...change } : c)));
  const shown = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    urls.current.push(url);
    return url;
  };
  const start = (word?: string) => {
    const key = uuid();
    setCards((cs) => [...cs, { key, id: null, state: "preparing", thumbUrl: null, word }]);
    return key;
  };
  const room = () => MAX - cards.filter((c) => c.state !== "error").length;

  /** Its files go up, then it's handed in. */
  const send = (key: string, page: Ready, source: Source, original?: { path: string; name: string }) => {
    update(key, { state: "uploading", thumbUrl: shown(page.thumb) });
    const run = queue.current.then(async () => {
      const id = uuid();
      const path = `${folder}${id}.${page.kind === "pdf" ? "pdf" : "jpg"}`;
      const thumbPath = `${folder}${id}.thumb.jpg`;
      try {
        await upload(path, page.main, page.kind === "pdf" ? "application/pdf" : "image/jpeg", () => {});
        await upload(thumbPath, page.thumb, "image/jpeg", () => {});
        const r = await addAnswerPage(attemptId, questionId, { path, thumbPath, kind: page.kind, source, width: page.width, height: page.height, bytes: page.main.size, original });
        if (!r.id) {
          void discardAnswerFiles(attemptId, [path, thumbPath]);
          throw new PageFileError(r.error ?? NOT_SENT);
        }
        update(key, { id: r.id, state: "saved" });
        return true;
      } catch (e) {
        update(key, { state: "error", error: e instanceof PageFileError ? e.message : NOT_SENT });
        return false;
      }
    });
    queue.current = run.then(() => {});
    return run;
  };

  const addPhoto = async (blob: Blob, source: Source, how: { crop?: boolean; page?: boolean }) => {
    const key = start();
    try {
      const p = await prepareImage(blob as File, how);
      const problem = pageProblem(p, check);
      if (problem) {
        update(key, { state: "error", retake: true, thumbUrl: shown(p.thumb), error: problemText(problem, 0).replace(/\. Retake page 0$/, ". Take it again.") });
        return;
      }
      await send(key, { kind: "image", main: p.photo, thumb: p.thumb, width: p.width, height: p.height }, source);
    } catch (e) {
      update(key, { state: "error", error: e instanceof PageFileError ? e.message : "That photo couldn't be opened. Take it again." });
    }
  };

  /** A photo the phone sent, already checked there. */
  const addFromPhone = async (page: PhonePage) => {
    const jpeg = (bytes: Uint8Array) => new Blob([bytes.slice()], { type: "image/jpeg" });
    const key = start();
    const ok = await send(key, { kind: "image", main: jpeg(page.photo), thumb: jpeg(page.thumb), width: page.width, height: page.height }, "phone");
    if (ok) void dropPhonePage(page.id);
    // Not saved: it stays with the phone's pages and comes back in a moment.
    else setCards((cs) => cs.filter((c) => c.key !== key));
  };

  const addFiles = async (list: FileList | null, types: readonly FileType[], source: Source, crop: boolean) => {
    setNote(null);
    let left = room();
    const skipped: string[] = [];
    for (const file of [...(list ?? [])]) {
      if (left <= 0) {
        skipped.push(`You can add at most ${MAX} pages.`);
        break;
      }
      const type: FileType | null = isWordFile(file) ? "word" : isPdfFile(file) ? "pdf" : isImageFile(file) ? "photo" : null;
      if (!type || !types.includes(type)) {
        skipped.push(
          isOldWordFile(file) && types.includes("word")
            ? `${file.name} is an older kind of Word file. In Word, choose Save As, pick .docx, then add it.`
            : `${file.name} can't be used here. Choose a ${fileKindsText(types)} file.`,
        );
        continue;
      }
      if (file.size > MAX_FILE_BYTES * (type === "word" ? 1 : 4)) {
        skipped.push(`${file.name} is too big. Choose a smaller file.`);
        continue;
      }
      if (type === "photo") {
        left -= 1;
        void addPhoto(file, source, { crop });
        continue;
      }
      const key = start(type === "word" ? file.name : undefined);
      try {
        let pages: Ready[];
        let original: { path: string; name: string } | undefined;
        if (type === "word") {
          const made = await prepareWord(file, left);
          if (made.more) skipped.push(`Only the first ${made.pages.length} pages of ${file.name} fit. Your teacher gets the whole Word file.`);
          pages = made.pages.map((p) => ({ kind: "image", main: p.photo, thumb: p.thumb, width: p.width, height: p.height }));
          original = { path: `${folder}${uuid()}.docx`, name: file.name };
          await upload(original.path, new Blob([file], { type: WORD_TYPE }), WORD_TYPE, () => {});
        } else {
          const made = await preparePdf(file, left);
          if (made.total > made.pages.length) skipped.push(`Only the first ${made.pages.length} pages of ${file.name} fit (at most ${MAX}).`);
          pages = made.pages.map((p) => ({ kind: "pdf", main: p.pdf, thumb: p.thumb, width: p.width, height: p.height }));
        }
        if (pages.length === 0) throw new PageFileError(`${file.name} has no pages.`);
        left -= pages.length;
        const made = pages.map((): Card => ({ key: uuid(), id: null, state: "uploading", thumbUrl: null, word: original?.name }));
        setCards((cs) => cs.flatMap((c) => (c.key === key ? made : [c])));
        const sent = pages.map((p, i) => send(made[i].key, p, source, original));
        // None of its pages were saved: nothing needs the Word file.
        if (original) void Promise.all(sent).then((all) => (all.some(Boolean) ? undefined : discardAnswerFiles(attemptId, [original.path])));
      } catch (e) {
        update(key, { state: "error", error: e instanceof PageFileError ? e.message : `${file.name} couldn't be opened. Choose it again.` });
      }
    }
    if (skipped.length) setNote(skipped.join(" "));
  };

  const remove = async (card: Card) => {
    setCards((cs) => cs.filter((c) => c.key !== card.key));
    if (!card.id) return;
    const r = await removeAnswerPage(card.id).catch(() => ({ error: "Couldn't remove it. Check your connection and try again." }));
    if (r.error) {
      setCards((cs) => [...cs, card]);
      setNote(r.error);
    }
  };
  return { cards, note, busy, count, full: room() <= 0, room: room(), addFiles, addPhoto, addFromPhone, remove };
}

function Pages({ cards, onRemove, locked }: { cards: Card[]; onRemove: (c: Card) => void; locked: boolean }) {
  if (cards.length === 0) return null;
  return (
    <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Pages" data-testid="answer-pages">
      {cards.map((c, i) => (
        <li key={c.key} className={`flex flex-col overflow-hidden rounded-lg border-2 bg-white ${c.state === "error" ? "border-red-500" : "border-slate-200"}`} data-testid="answer-page" data-state={c.state}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a signed or local link to the student's own page */}
          {c.thumbUrl ? <img src={c.thumbUrl} alt={`Page ${i + 1}`} className="aspect-square w-full bg-slate-100 object-contain" /> : <div className="aspect-square w-full bg-slate-100" />}
          <div className="flex flex-1 flex-col justify-between gap-1 px-2 py-1.5 text-sm">
            <p className={c.state === "error" ? "font-medium text-red-700" : "text-slate-700"} role={c.state === "error" ? "alert" : undefined}>
              {c.state === "error" ? c.error : c.state === "saved" ? `✓ Saved · page ${i + 1}` : c.state === "preparing" ? "Checking…" : "Uploading…"}
            </p>
            {!locked && (c.state === "saved" || c.state === "error") && (
              <button type="button" className="min-h-9 self-start font-semibold text-brand-700 underline" onClick={() => onRemove(c)} aria-label={`Remove page ${i + 1}`}>
                Remove
              </button>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => (
  <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
    {children}
  </p>
);

/** During a quiz or test: a question answered with a file. */
export function FileAnswerInput({ attemptId, questionId, types, given, onCount, onBusy, onPick, disabled }: {
  /** Null in a preview: nothing can be sent. */
  attemptId: string | null;
  questionId: string;
  types: readonly FileType[];
  /** Pages already handed in. */
  given: number;
  onCount: (n: number) => void;
  onBusy: (busy: boolean) => void;
  /** The browser's file window is about to open (it isn't leaving the test). */
  onPick: () => void;
  disabled: boolean;
}) {
  const [files, setFiles] = useState<{ folder: string; pages: AnswerPage[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!attemptId) return;
    let live = true;
    getMyAnswerFiles(attemptId)
      .catch(() => null)
      .then((r) => {
        if (!live) return;
        setFailed(!r);
        if (r) setFiles({ folder: r.folder, pages: r.pages.filter((p) => p.questionId === questionId) });
      });
    return () => {
      live = false;
    };
  }, [attemptId, questionId, tries]);
  return (
    <div className="mt-3 rounded-lg border-[1.5px] border-box p-4" data-testid="file-answer">
      <p className="font-semibold text-slate-900">Answer with a file</p>
      <p className="mt-0.5 text-sm text-slate-600">
        {fileKindsText(types)} · up to {MAX} pages
      </p>
      {!attemptId ? (
        <p className="mt-3 text-slate-700">Students choose their file here. Nothing is uploaded in a preview.</p>
      ) : files ? (
        <FileAnswer attemptId={attemptId} questionId={questionId} types={types} folder={files.folder} first={files.pages} onCount={onCount} onBusy={onBusy} onPick={onPick} disabled={disabled} />
      ) : failed ? (
        <button type="button" className={`${secondaryButtonClass} mt-3`} onClick={() => setTries(tries + 1)}>
          Couldn&rsquo;t load this. Try again
        </button>
      ) : (
        <p className="mt-3 text-sm text-slate-600">{given > 0 ? "Loading your file…" : "Loading…"}</p>
      )}
    </div>
  );
}

function FileAnswer({ attemptId, questionId, types, folder, first, onCount, onBusy, onPick, disabled }: {
  attemptId: string;
  questionId: string;
  types: readonly FileType[];
  folder: string;
  first: AnswerPage[];
  onCount: (n: number) => void;
  onBusy: (busy: boolean) => void;
  onPick: () => void;
  disabled: boolean;
}) {
  const pages = usePages({ attemptId, questionId, folder, first, check: "relaxed", onCount, onBusy });
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="mt-3 space-y-3">
      <Pages cards={pages.cards} onRemove={(c) => void pages.remove(c)} locked={disabled} />
      {pages.note && <Note>{pages.note}</Note>}
      <button
        type="button"
        className={secondaryButtonClass}
        disabled={disabled || pages.full}
        onClick={() => {
          onPick();
          input.current?.click();
        }}
      >
        {pages.cards.length ? "Add another file" : "Choose a file"}
      </button>
      <input
        ref={input}
        type="file"
        accept={types.map((t) => ACCEPT[t]).join(",")}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          void pages.addFiles(e.target.files, types, "file", false);
          e.target.value = "";
        }}
        data-testid="answer-file-input"
      />
    </div>
  );
}

/** After submitting: photos of the answers written on paper, while there's time. Nothing when this one doesn't take them. */
export function PaperPhotos({ attemptId }: { attemptId: string }) {
  const [files, setFiles] = useState<{ folder: string; pages: AnswerPage[]; photos: PaperPhotosInfo; ahead: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    getMyAnswerFiles(attemptId)
      .catch(() => null)
      .then((r) => {
        if (!live) return;
        setFailed(!r);
        // The clock of this device against the server's.
        if (r?.photos) setFiles({ folder: r.folder, pages: r.pages.filter((p) => p.questionId === null), photos: r.photos, ahead: Date.now() - Date.parse(r.photos.serverNow) });
      });
    return () => {
      live = false;
    };
  }, [attemptId, tries]);
  if (failed) {
    return (
      <button type="button" className={secondaryButtonClass} onClick={() => setTries(tries + 1)}>
        Couldn&rsquo;t check for paper answers. Try again
      </button>
    );
  }
  return files && <Photos attemptId={attemptId} {...files} />;
}

function Photos({ attemptId, folder, pages: first, photos, ahead }: { attemptId: string; folder: string; pages: AnswerPage[]; photos: PaperPhotosInfo; ahead: number }) {
  const until = Date.parse(photos.until) + ahead;
  // Whose page this is: their folder starts with who they are.
  const me = folder.split("/")[0];
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(t);
  }, []);
  const left = minutesLeft(until, now);
  const over = left <= 0;
  const pages = usePages({ attemptId, questionId: null, folder, first, check: photos.photoCheck });
  const [crop, setCrop] = useState(true);
  const [tool, setTool] = useState<"phone" | "webcam" | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  // Photos a phone sent while this page was closed come in when it opens.
  const fromPhone = useRef(pages.addFromPhone);
  useEffect(() => {
    fromPhone.current = pages.addFromPhone;
  });
  useEffect(() => {
    let live = true;
    void claimPhonePages(attemptId, me).then((list) => {
      if (live) list.forEach((p) => void fromPhone.current(p));
    });
    return () => {
      live = false;
    };
  }, [attemptId, me]);
  const numbers = photos.questions.map((q) => q.number);
  if (over) {
    return (
      <section className="panel p-6" aria-labelledby="paper-photos" data-testid="paper-photos">
        <h2 id="paper-photos" className="text-lg font-semibold text-slate-900">
          Your paper answers
        </h2>
        <p className="mt-1 text-slate-700">
          {pages.count > 0
            ? `✓ ${pages.count} ${pages.count === 1 ? "page" : "pages"} handed in.`
            : "The time to add photos is over. Give your paper to your teacher."}
        </p>
      </section>
    );
  }
  return (
    <section className="panel space-y-4 p-6" aria-labelledby="paper-photos" data-testid="paper-photos">
      <div>
        <h2 id="paper-photos" className="text-lg font-semibold text-slate-900">
          One more step: your paper answers
        </h2>
        <p className="mt-1 text-slate-700">Take a photo of each page with {numbers.length === 1 ? "this question" : "these questions"}:</p>
      </div>
      <ul className="divide-y divide-slate-200 rounded-lg border border-slate-300">
        {photos.questions.map((q) => (
          <li key={q.number} className="px-4 py-2.5 text-slate-900">
            <span className="font-semibold">{q.number}.</span> <span className="line-clamp-2 inline">{plainText(q.prompt)}</span>
          </li>
        ))}
      </ul>
      <Pages cards={pages.cards} onRemove={(c) => void pages.remove(c)} locked={false} />
      {pages.cards.some((c) => c.retake) && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{RETAKE_TIP}</p>}
      {pages.note && <Note>{pages.note}</Note>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={`${primaryButtonClass} [@media(pointer:fine)]:hidden`} disabled={pages.full} onClick={() => camera.current?.click()}>
          {pages.count ? "Take another photo" : "Take photos"}
        </button>
        <button type="button" className={`${primaryButtonClass} hidden [@media(pointer:fine)]:inline-flex`} aria-pressed={tool === "phone"} onClick={() => setTool(tool === "phone" ? null : "phone")} data-testid="photos-phone">
          Use your phone
        </button>
        <button type="button" className={`${secondaryButtonClass} hidden [@media(pointer:fine)]:inline-flex`} aria-pressed={tool === "webcam"} onClick={() => setTool(tool === "webcam" ? null : "webcam")}>
          Use this computer&rsquo;s camera
        </button>
        <button type="button" className={secondaryButtonClass} disabled={pages.full} onClick={() => files.current?.click()}>
          Choose photos
        </button>
      </div>
      <CropChoice crop={crop} onChange={setCrop} />
      {(["camera", "file"] as const).map((source) => (
        <input
          key={source}
          ref={source === "camera" ? camera : files}
          type="file"
          accept={source === "camera" ? "image/*" : `${ACCEPT.photo},${ACCEPT.pdf}`}
          capture={source === "camera" ? "environment" : undefined}
          multiple={source === "file"}
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            void pages.addFiles(e.target.files, ["photo", "pdf"], source, crop);
            e.target.value = "";
          }}
          data-testid={`photos-${source}-input`}
        />
      ))}
      {tool === "webcam" && <Webcam level={photos.photoCheck} room={pages.room} onCapture={(blob, cropped) => void pages.addPhoto(blob, "camera", { page: cropped })} onClose={() => setTool(null)} />}
      {tool === "phone" && <PhonePanel assignmentId={attemptId} me={me} onPage={(p) => void pages.addFromPhone(p)} onClose={() => setTool(null)} note="It stops when your time to add photos is over. No sign-in on the phone." />}
      <p className="text-sm text-slate-700" role="status" data-testid="photos-status">
        {pages.busy ? "Uploading…" : pages.count > 0 ? `✓ ${pages.count} ${pages.count === 1 ? "page" : "pages"} handed in. ` : ""}
        You have {left} {left === 1 ? "minute" : "minutes"}. Each photo is handed in when it says Saved. {numbers.length > 0 && pages.count === 0 && `Label each page with its number (${questionsText(numbers)}).`}
      </p>
    </section>
  );
}
