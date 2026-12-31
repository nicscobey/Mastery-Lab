"use client";

import type { EndedClass } from "@/lib/student-pages-data";
import { PageTop } from "@/app/ui/page-top";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { FeedbackView, scoreText } from "@/app/ui/hand-in/feedback";
import { SelfScore } from "@/app/ui/hand-in/self-score";
import { PdfPages } from "@/app/ui/hand-in/pdf-pages";
import { claimPhonePages, dropPhonePage, PhonePanel, type PhonePage } from "@/app/ui/hand-in/phone-panel";
import { CropChoice } from "@/app/ui/hand-in/crop-choice";
import { Webcam } from "@/app/ui/hand-in/webcam";
import { ExcusedNote, LateClosedNote } from "@/app/ui/excused-note";
import { RubricToRead } from "@/app/ui/rubric/view";
import { LocalTime } from "@/app/ui/local-time";
import { HandInUpdated } from "@/app/ui/work-updated";
import { SubmitWord } from "@/app/ui/submit-by";
import { RichContent } from "@/app/ui/rich-content";
import { instructionsHasContent } from "@/lib/instructions";
import { HEIC_MESSAGE, isImageFile, isPdfFile, PageFileError, prepareImage, preparePdf } from "@/lib/hand-in/image";
import { ACCEPT, addWorkText, fileKindsText, MAX_FILE_BYTES, MAX_PAGES, pointsText, type FileType } from "@/lib/hand-in/settings";
import { pageProblem, problemText, RETAKE_TIP, type PageProblem } from "@/lib/hand-in/sharpness";
import { isOldWordFile, isWordFile, prepareWord, WORD_TYPE } from "@/lib/hand-in/word";
import {
  addHandInPage,
  arrangeHandInPages,
  discardHandInFiles,
  handInWork,
  type HandedIn,
  removeHandInPage,
  retryHandInStitch,
  startHandInAgain,
} from "@/lib/hand-in-student-actions";
import { firstNameOf } from "@/lib/class-overview";
import { SomeoneElse } from "@/app/ui/someone-else";
import { nameList } from "@/lib/who";
import type { HandedInVersion, HandInGroup, MyHandIn } from "@/lib/student-hand-ins";
import { upload } from "@/lib/hand-in/upload";
import { PaperScoreCard, SubmitHow } from "@/app/ui/hand-in/submit-how";
import { takesFiles } from "@/lib/submit-by";
import type { PaperScore } from "@/lib/student-class-grade";

// A student's hand-in (docs/hand-in-grader-calendar-design.md, Part 1): the
// teacher's instructions, then either the draft (take or choose a photo of
// each page; each is checked, shrunk and uploaded as it's added, and saved
// as a draft) or the receipt (exactly the PDF the teacher sees). Nothing is
// handed in until "Hand in N pages".

const WORD_NOT_SENT = "That Word file didn't upload. Check your connection, then add it again.";

type Card = {
  key: string;
  /** The saved page's id (null while it's being prepared or uploaded). */
  id: string | null;
  state: "preparing" | "uploading" | "retrying" | "saved" | "error";
  error?: string;
  kind: "image" | "pdf";
  source: "file" | "camera" | "phone";
  /** The Word file it was made from. */
  word?: string | null;
  rotation: number;
  thumbUrl: string | null;
  sharpness: number | null;
  brightness: number | null;
};

const SOURCE_LABELS: Record<Card["source"], string> = { file: "chosen file", camera: "from this camera", phone: "from phone" };

/** Its Word file, uploaded once for all its pages. */
type Original = { path: string; name: string; failed: boolean };

const LOST = "Couldn't reach STEMwise. Check your connection, then try again.";

function uuid() {
  return crypto.randomUUID();
}

export function StudentHandIn({ handIn, paperScore = null, studentId, version = null, now, back, lateClosed = false, ended = null }: { handIn: MyHandIn; /** Typed by the teacher, once it's shared. */ paperScore?: PaperScore | null; studentId: string; /** Which version of the instructions this is. */ version?: string | null; now: number; back?: React.ReactNode; /** Its semester is closed to late work. */ lateClosed?: boolean; /** Its class has ended. */ ended?: EndedClass | null }) {
  const closed = lateClosed || (handIn.closeAt !== null && Date.parse(handIn.closeAt) <= now);
  const late = !handIn.excused && handIn.dueAt !== null && Date.parse(handIn.dueAt) < now;
  const latest = handIn.versions[0] ?? null;
  // The receipt shows once handed in, unless a new draft has been started.
  // Files are added here only when the teacher takes them.
  const files = takesFiles(handIn.submitBy);
  const showReceipt = latest !== null && (handIn.draft.length === 0 || !files);
  // A paper past its due time may be with the teacher: late only once they say it's missing.
  const overdue = late && !latest && (handIn.submitBy === "online" || handIn.paper === "missing");
  // The paper is with the teacher: nothing more to add, unless they'd started to.
  const checkedIn = handIn.paper === "in" && !latest && handIn.draft.length === 0;
  return (
    <article className="space-y-5" data-testid="student-hand-in">
      <PageTop className="space-y-1">
        {back}
        <h1 className="page-title">{handIn.title}</h1>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-700">
          <span className="rounded-md bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-800">Hand-in</span>
          {handIn.className && <span>{handIn.className}</span>}
          <span aria-hidden>·</span>
          {handIn.dueAt ? (
            <span className={overdue ? "font-medium text-red-700" : undefined} data-testid="hand-in-due">
              Due <LocalTime value={handIn.dueAt} />
              {overdue && " · past due"}
            </span>
          ) : (
            <span>No due date</span>
          )}
          <span aria-hidden>·</span>
          <span>{pointsText(handIn.points)}</span>
          <span aria-hidden>·</span>
          <SubmitWord by={handIn.submitBy} whole className="text-slate-700" />
        </p>
        {handIn.closeAt && !closed && late && files && !checkedIn && (
          <p className="text-sm text-slate-700">
            You can still hand it in until <LocalTime value={handIn.closeAt} />. It will be marked late.
          </p>
        )}
      </PageTop>

      {handIn.excused && <ExcusedNote what="hand-in" still={latest ? undefined : "There's nothing to hand in."} />}

      {!showReceipt && !handIn.excused && !closed && (
        <HandInUpdated
          id={handIn.assignmentId}
          studentId={studentId}
          version={version}
          parts={{ html: handIn.instructionsHtml, points: handIn.points, rubric: (handIn.rubric?.rows ?? []).map(({ title, points }) => ({ title, points })), fileTypes: files ? handIn.fileTypes : undefined, submitBy: handIn.submitBy, submitNote: handIn.submitNote ?? "" }}
          photos={files ? handIn.draft.length : 0}
        />
      )}

      {instructionsHasContent(handIn.instructionsHtml) && (
        <div className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm text-slate-800" data-testid="hand-in-instructions">
          <p className="mb-1 text-xs font-semibold text-slate-500">From your teacher</p>
          <RichContent html={handIn.instructionsHtml} files={handIn.instructionsFiles} />
        </div>
      )}

      {handIn.rubric && !(showReceipt && latest.feedback?.detail) && (
        <details className="panel group overflow-hidden" open={!latest} data-testid="how-its-scored">
          <summary className="bar flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 [&::-webkit-details-marker]:hidden">
            <h2 className="text-lg font-bold">How it’s scored</h2>
            <svg viewBox="0 0 20 20" className="size-5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m5 8 5 5 5-5" />
            </svg>
          </summary>
          <RubricToRead rubric={handIn.rubric} />
        </details>
      )}

      {handIn.group && !handIn.excused && <GroupPanel group={handIn.group} />}

      {paperScore && <PaperScoreCard score={paperScore} />}

      {!handIn.excused && handIn.submitBy !== "online" && !showReceipt && !lateClosed && <SubmitHow handIn={handIn} closed={closed} scored={paperScore !== null} />}

      {showReceipt ? (
        <Receipt handIn={handIn} studentId={studentId} version={latest} closed={closed || handIn.excused || !files} earlier={handIn.versions.slice(1)} />
      ) : handIn.excused || checkedIn || (!files && !lateClosed) ? null : lateClosed ? (
        <LateClosedNote what="hand this in" ended={ended} />
      ) : closed ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800" role="status" data-testid="hand-in-closed">
          Hand-ins for this closed <LocalTime value={handIn.closeAt!} />. Talk to your teacher if you still need to hand it in.
        </p>
      ) : (
        <Draft key={[studentId, ...handIn.draft.map((p) => p.id)].join()} handIn={handIn} studentId={studentId} handedInBefore={latest !== null} />
      )}

      {handIn.versions.length > (showReceipt ? 1 : 0) && <EarlierVersions handIn={handIn} versions={showReceipt ? handIn.versions.slice(1) : handIn.versions} />}
    </article>
  );
}

/** Who hands it in together. */
function GroupPanel({ group }: { group: HandInGroup }) {
  if (!group.name) return <p className="text-sm text-slate-700" data-testid="hand-in-group">You aren&rsquo;t in a group for this one, so hand in your own.</p>;
  return (
    <section className="panel overflow-hidden" aria-labelledby="hand-in-group" data-testid="hand-in-group">
      <h2 id="hand-in-group" className="bar px-4 py-2 text-lg font-bold">
        {group.name}
      </h2>
      <p className="px-4 py-3 text-sm">{group.others.length > 0 ? nameList(["You", ...group.others]) : "Just you so far"}</p>
    </section>
  );
}

/** "the whole table", "the whole team". */
const wholeGroup = (name: string) => `the whole ${/table/i.test(name) ? "table" : /team/i.test(name) ? "team" : "group"}`;

// ---------------------------------------------------------------------------
// The draft

function fromSaved(handIn: MyHandIn): Card[] {
  return handIn.draft.map((p) => ({
    key: p.id,
    id: p.id,
    state: "saved",
    kind: p.kind,
    source: p.source,
    word: p.originalName,
    rotation: p.rotation,
    thumbUrl: p.thumbUrl,
    sharpness: p.sharpness,
    brightness: p.brightness,
  }));
}

function Draft({ handIn, studentId, handedInBefore }: { handIn: MyHandIn; studentId: string; handedInBefore: boolean }) {
  const router = useRouter();
  const team = handIn.group?.name ?? null;
  const takes = (t: FileType) => handIn.fileTypes.includes(t);
  const [cards, setCards] = useState<Card[]>(() => fromSaved(handIn));
  const [note, setNote] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [handingIn, startHandIn] = useTransition();
  const [handInError, setHandInError] = useState<string | null>(null);
  /** Hand in was refused by the check of who is signed in. */
  const [notMine, setNotMine] = useState(false);
  const [dragging, setDragging] = useState(false);
  // Moves, turns and removals still on their way to the database.
  const [saving, setSaving] = useState(0);
  // The computer's camera or the phone, when open.
  const [tool, setTool] = useState<"webcam" | "phone" | null>(null);
  const [crop, setCrop] = useState(true);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const urls = useRef<string[]>([]);
  const cameraInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const statusId = useId();

  useEffect(() => {
    const made = urls.current;
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const busy = cards.some((c) => c.state === "preparing" || c.state === "uploading" || c.state === "retrying");
  const saved = cards.filter((c) => c.state === "saved");
  const problems = cards.map((c) => (c.kind === "image" && c.sharpness !== null && c.brightness !== null ? pageProblem({ sharpness: c.sharpness, brightness: c.brightness }, handIn.sharpness) : null));
  const blocking = problems.filter(Boolean).length;
  const failed = cards.filter((c) => c.state === "error").length;
  const count = saved.length;

  // Warn before leaving while a page is still uploading or a change saving.
  const unsaved = busy || saving > 0;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const update = (key: string, change: Partial<Card>) => setCards((cs) => cs.map((c) => (c.key === key ? { ...c, ...change } : c)));

  // Photos a phone sent while this page was closed come in when it opens.
  const addFromPhoneRef = useRef<(page: PhonePage) => void>(() => {});
  useEffect(() => {
    let live = true;
    void claimPhonePages(handIn.assignmentId, studentId).then((pages) => {
      if (live) pages.forEach((p) => addFromPhoneRef.current(p));
    });
    return () => {
      live = false;
    };
  }, [handIn.assignmentId, studentId]);

  /** One page: its files go up, then it joins the draft. In order, one at a time. */
  const send = (
    key: string,
    kind: Card["kind"],
    source: Card["source"],
    files: { main: Blob; thumb: Blob },
    meta: { width: number | null; height: number | null; sharpness: number | null; brightness: number | null },
    after?: (saved: boolean) => void,
    original?: Original,
  ) => {
    queue.current = queue.current.then(async () => {
      const id = uuid();
      const folder = `${studentId}/${handIn.assignmentId}/draft/`;
      const path = `${folder}${id}.${kind === "pdf" ? "pdf" : "jpg"}`;
      const thumbPath = `${folder}${id}.thumb.jpg`;
      update(key, { state: "uploading" });
      try {
        if (original?.failed) throw new PageFileError(WORD_NOT_SENT);
        const retry = () => update(key, { state: "retrying" });
        await upload(path, files.main, kind === "pdf" ? "application/pdf" : "image/jpeg", retry);
        await upload(thumbPath, files.thumb, "image/jpeg", retry);
        const r = await addHandInPage(handIn.assignmentId, { path, thumbPath, kind, source, ...meta, bytes: files.main.size, ...(original && { original: { path: original.path, name: original.name } }) });
        if (!r.id) {
          void discardHandInFiles([path, thumbPath]);
          throw new PageFileError(r.error ?? "That page didn't save. Add it again.");
        }
        update(key, { id: r.id, state: "saved" });
        setSaveError(null);
        after?.(true);
      } catch (e) {
        update(key, { state: "error", error: e instanceof PageFileError ? e.message : "That page didn't upload. Check your connection, then add it again." });
        after?.(false);
      }
    });
  };

  /** A picture from this computer's camera: the same steps as a chosen photo. */
  const addCapture = async (blob: Blob, cropped: boolean) => {
    if (cards.filter((c) => c.state !== "error").length >= MAX_PAGES) {
      setNote(`A hand-in can have at most ${MAX_PAGES} pages.`);
      return;
    }
    const key = uuid();
    setCards((cs) => [...cs, { key, id: null, state: "preparing", kind: "image", source: "camera", rotation: 0, thumbUrl: null, sharpness: null, brightness: null }]);
    try {
      const p = await prepareImage(blob, { page: cropped });
      const url = URL.createObjectURL(p.thumb);
      urls.current.push(url);
      update(key, { thumbUrl: url, sharpness: p.sharpness, brightness: p.brightness });
      send(key, "image", "camera", { main: p.photo, thumb: p.thumb }, { width: p.width, height: p.height, sharpness: p.sharpness, brightness: p.brightness });
    } catch (e) {
      update(key, { state: "error", error: e instanceof PageFileError ? e.message : "That picture couldn't be saved. Take it again." });
    }
  };

  /** A page the phone sent (already shrunk and checked there): upload it as this student, then it leaves the phone's list. */
  const addFromPhone = (page: PhonePage) => {
    const key = uuid();
    const thumb = new Blob([page.thumb.slice()], { type: "image/jpeg" });
    const url = URL.createObjectURL(thumb);
    urls.current.push(url);
    setCards((cs) => [...cs, { key, id: null, state: "uploading", kind: "image", source: "phone", rotation: 0, thumbUrl: url, sharpness: page.sharpness, brightness: page.brightness }]);
    send(
      key,
      "image",
      "phone",
      { main: new Blob([page.photo.slice()], { type: "image/jpeg" }), thumb },
      { width: page.width, height: page.height, sharpness: page.sharpness, brightness: page.brightness },
      (ok) => {
        if (ok) void dropPhonePage(page.id);
        // Not saved: it stays with the phone's pages and comes back in a moment.
        else setCards((cs) => cs.filter((c) => c.key !== key));
      },
    );
  };

  /** A Word file: laid out here as pages, then the file goes up once and its pages after it. Returns how many pages it made. */
  const addWord = async (file: File, source: Card["source"], room: number, skipped: string[]): Promise<number> => {
    const key = uuid();
    const card: Card = { key, id: null, state: "preparing", kind: "image", source, word: file.name, rotation: 0, thumbUrl: null, sharpness: null, brightness: null };
    setCards((cs) => [...cs, card]);
    try {
      const { pages, more } = await prepareWord(file, room);
      if (more) skipped.push(`Only the first ${pages.length} pages of ${file.name} fit (at most ${MAX_PAGES} pages). Your teacher gets the whole Word file.`);
      const made = pages.map((p) => {
        const url = URL.createObjectURL(p.thumb);
        urls.current.push(url);
        return { ...card, key: uuid(), state: "uploading" as const, thumbUrl: url };
      });
      setCards((cs) => cs.flatMap((c) => (c.key === key ? made : [c])));
      const original: Original = { path: `${studentId}/${handIn.assignmentId}/draft/${uuid()}.docx`, name: file.name, failed: false };
      queue.current = queue.current.then(async () => {
        try {
          await upload(original.path, new Blob([file], { type: WORD_TYPE }), WORD_TYPE, () => update(made[0].key, { state: "retrying" }));
        } catch {
          original.failed = true;
        }
      });
      let kept = 0;
      pages.forEach((p, i) =>
        send(
          made[i].key,
          "image",
          source,
          { main: p.photo, thumb: p.thumb },
          { width: p.width, height: p.height, sharpness: null, brightness: null },
          (ok) => {
            if (ok) kept++;
            // None of its pages joined the draft: nothing needs the file.
            else if (i === pages.length - 1 && kept === 0) void discardHandInFiles([original.path]);
          },
          original,
        ),
      );
      return pages.length;
    } catch {
      update(key, { state: "error", error: `${file.name} couldn't be turned into pages. ${takes("pdf") ? "Save it as a PDF and add that." : "Open it in Word, save it again as .docx, and add that."}` });
      return 0;
    }
  };

  const addFiles = async (list: FileList | File[] | null, source: Card["source"]) => {
    const files = [...(list ?? [])];
    if (files.length === 0) return;
    setNote(null);
    let room = MAX_PAGES - cards.filter((c) => c.state !== "error").length;
    const skipped: string[] = [];
    for (const file of files) {
      if (room <= 0) {
        skipped.push(`A hand-in can have at most ${MAX_PAGES} pages.`);
        break;
      }
      const type: FileType | null = isWordFile(file) ? "word" : isPdfFile(file) ? "pdf" : isImageFile(file) ? "photo" : null;
      if (type === null || !takes(type)) {
        skipped.push(
          isOldWordFile(file) && takes("word")
            ? `${file.name} is an older kind of Word file. In Word, choose Save As, pick .docx, then add it.`
            : `${file.name} can't be handed in here. Choose a ${fileKindsText(handIn.fileTypes)} file.`,
        );
        continue;
      }
      if (file.size > MAX_FILE_BYTES * (type === "word" ? 1 : 4)) {
        skipped.push(`${file.name} is too big. Choose a smaller file.`);
        continue;
      }
      if (type === "word") {
        room -= await addWord(file, source, room, skipped);
        continue;
      }
      if (type === "pdf") {
        const key = uuid();
        setCards((cs) => [...cs, { key, id: null, state: "preparing", kind: "pdf", source, rotation: 0, thumbUrl: null, sharpness: null, brightness: null }]);
        try {
          const { pages, total } = await preparePdf(file, room);
          if (pages.length === 0) throw new PageFileError(`${file.name} has no pages.`);
          if (total > pages.length) skipped.push(`Only the first ${pages.length} pages of ${file.name} fit (at most ${MAX_PAGES} pages).`);
          const keys = pages.map(() => uuid());
          setCards((cs) =>
            cs.flatMap((c) =>
              c.key === key
                ? pages.map((p, i) => {
                    const url = URL.createObjectURL(p.thumb);
                    urls.current.push(url);
                    return { key: keys[i], id: null, state: "uploading" as const, kind: "pdf" as const, source, rotation: 0, thumbUrl: url, sharpness: null, brightness: null };
                  })
                : [c],
            ),
          );
          pages.forEach((p, i) => send(keys[i], "pdf", source, { main: p.pdf, thumb: p.thumb }, { width: p.width, height: p.height, sharpness: null, brightness: null }));
          room -= pages.length;
        } catch (e) {
          update(key, { state: "error", error: e instanceof PageFileError ? e.message : `${file.name} couldn't be opened. Choose it again.` });
        }
        continue;
      }
      const key = uuid();
      room -= 1;
      setCards((cs) => [...cs, { key, id: null, state: "preparing", kind: "image", source, rotation: 0, thumbUrl: null, sharpness: null, brightness: null }]);
      try {
        const p = await prepareImage(file, { crop });
        const url = URL.createObjectURL(p.thumb);
        urls.current.push(url);
        update(key, { thumbUrl: url, sharpness: p.sharpness, brightness: p.brightness });
        send(key, "image", source, { main: p.photo, thumb: p.thumb }, { width: p.width, height: p.height, sharpness: p.sharpness, brightness: p.brightness });
      } catch (e) {
        update(key, { state: "error", error: e instanceof PageFileError ? e.message : "That photo couldn't be opened. Take it again." });
      }
    }
    if (skipped.length) setNote(skipped.join(" "));
  };

  useEffect(() => {
    addFromPhoneRef.current = addFromPhone;
  });

  /** Saves the saved pages' order and turns (pages still uploading wait). */
  const arrange = (next: Card[]) => {
    setCards(next);
    const list = next.filter((c) => c.state === "saved" && c.id).map((c) => ({ id: c.id!, rotation: c.rotation }));
    setSaving((n) => n + 1);
    void arrangeHandInPages(handIn.assignmentId, list)
      .then((r) => {
        if (r.error) {
          setSaveError(r.error);
          if (!r.retry) router.refresh();
        } else setSaveError(null);
      })
      .catch(() => setSaveError("Couldn't save. Check your connection and try again."))
      .finally(() => setSaving((n) => n - 1));
  };

  const move = (key: string, by: -1 | 1) => {
    const i = cards.findIndex((c) => c.key === key);
    const j = i + by;
    if (i < 0 || j < 0 || j >= cards.length) return;
    const next = [...cards];
    [next[i], next[j]] = [next[j], next[i]];
    arrange(next);
    requestAnimationFrame(() => document.getElementById(`page-${key}-${by < 0 ? "up" : "down"}`)?.focus());
  };

  const rotate = (key: string) => arrange(cards.map((c) => (c.key === key ? { ...c, rotation: (c.rotation + 90) % 360 } : c)));

  const remove = (card: Card) => {
    setCards((cs) => cs.filter((c) => c.key !== card.key));
    if (card.id) {
      setSaving((n) => n + 1);
      void removeHandInPage(card.id)
        .then((r) => {
          if (r.error) {
            setSaveError(r.error);
            router.refresh();
          }
        })
        .catch(() => setSaveError("Couldn't save. Check your connection and try again."))
        .finally(() => setSaving((n) => n - 1));
    }
  };

  const lost = useRef(false);
  const handIn_ = () => {
    setHandInError(null);
    startHandIn(async () => {
      const r = await handInWork(handIn.assignmentId, studentId).catch((): HandedIn => ({ error: LOST }));
      setNotMine(r.someoneElse === true);
      if (r.someoneElse) return;
      if (r.error) {
        setHandInError(r.error);
        // It may have got through before the connection dropped: then the page shows the receipt.
        if (lost.current && r.error !== LOST) router.refresh();
        lost.current = r.error === LOST;
        return;
      }
    });
  };

  const canHandIn = count > 0 && !busy && saving === 0 && blocking === 0 && failed === 0 && !handingIn;
  const why =
    count === 0 && !busy
      ? null
      : busy
        ? "Wait for every page to finish uploading."
        : blocking > 0
          ? `Retake or remove ${blocking === 1 ? "the page" : `the ${blocking} pages`} marked in red.`
          : failed > 0
            ? "Remove the pages that didn't upload, or add them again."
            : null;

  return (
    <section aria-labelledby="draft-heading" className="space-y-4" data-testid="hand-in-draft">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="draft-heading" className="text-lg font-semibold text-slate-900">
          {team ? "Your group’s work" : handedInBefore ? "Hand in again" : "Your pages"}
        </h2>
        <p id={statusId} role="status" className="text-sm text-slate-600" data-testid="draft-status">
          {busy ? (
            "Uploading…"
          ) : saving > 0 ? (
            "Saving…"
          ) : saveError ? (
            <span className="text-red-700">{saveError}</span>
          ) : count > 0 ? (
            <span className="text-emerald-700">✓ Saved as a draft</span>
          ) : (
            ""
          )}
        </p>
      </div>
      {team && (
        <p className="text-sm text-slate-700">
          <span className="font-semibold">One of you hands in for {wholeGroup(team)}.</span> Only you see these pages until then.
        </p>
      )}
      {handedInBefore &&
        (team && handIn.group?.handedIn && !handIn.group.handedIn.byMe ? (
          <p className="text-sm text-slate-700">
            {handIn.group.handedIn.by} handed in for {handIn.group.handedIn.for}, <LocalTime value={handIn.group.handedIn.at} />. If you hand these in too, yours is the newest, and that&rsquo;s the one your teacher grades.
          </p>
        ) : (
          <p className="text-sm text-slate-700">Your earlier hand-in is kept. Your teacher grades the newest one you hand in.</p>
        ))}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void addFiles(e.dataTransfer.files, "file");
        }}
        className={`rounded-xl border-2 border-dashed p-4 sm:p-6 ${dragging ? "border-brand-500 bg-brand-50" : "border-slate-300 bg-white"}`}
        data-testid="hand-in-drop"
      >
        {cards.length === 0 && <p className="mb-3 text-center text-sm text-slate-700">{addWorkText(handIn.fileTypes)}</p>}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {takes("photo") && (
            <button type="button" className={primaryButtonClass} onClick={() => cameraInput.current?.click()} data-testid="take-photo">
              Take photo
            </button>
          )}
          <button type="button" className={takes("photo") ? secondaryButtonClass : primaryButtonClass} onClick={() => fileInput.current?.click()} data-testid="choose-files">
            Choose files
          </button>
          <span className="hidden text-sm text-slate-500 sm:inline">or drag them here</span>
        </div>
        {/* On a computer: its own camera, or a phone (a phone uses Take photo). */}
        {takes("photo") && (<>
        <div className="mt-3 hidden flex-wrap items-center justify-center gap-2 [@media(pointer:fine)]:flex">
          <button
            type="button"
            className={secondaryButtonClass}
            aria-pressed={tool === "webcam"}
            onClick={() => setTool((t) => (t === "webcam" ? null : "webcam"))}
            data-testid="use-webcam"
          >
            Use this computer&rsquo;s camera
          </button>
          <button
            type="button"
            className={secondaryButtonClass}
            aria-pressed={tool === "phone"}
            onClick={() => setTool((t) => (t === "phone" ? null : "phone"))}
            data-testid="use-phone"
          >
            Use your phone
          </button>
        </div>
        <CropChoice crop={crop} onChange={setCrop} />
        </>)}
        <p className="mt-2 text-center text-xs text-slate-500">{fileKindsText(handIn.fileTypes)} · up to {MAX_PAGES} pages</p>
        <input
          ref={cameraInput}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            void addFiles(e.target.files, "camera");
            e.target.value = "";
          }}
          data-testid="camera-input"
        />
        <input
          ref={fileInput}
          type="file"
          accept={handIn.fileTypes.map((t) => ACCEPT[t]).join(",")}
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            void addFiles(e.target.files, "file");
            e.target.value = "";
          }}
          data-testid="file-input"
        />
      </div>

      {tool === "webcam" && takes("photo") && (
        <Webcam
          level={handIn.sharpness}
          room={MAX_PAGES - cards.filter((c) => c.state !== "error").length}
          onCapture={(blob, cropped) => void addCapture(blob, cropped)}
          onClose={() => setTool(null)}
        />
      )}
      {tool === "phone" && takes("photo") && <PhonePanel assignmentId={handIn.assignmentId} me={studentId} onPage={addFromPhone} onClose={() => setTool(null)} />}

      {note && (
        <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {note}
        </p>
      )}

      {cards.length > 0 && (
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label="Pages" data-testid="draft-pages">
          {cards.map((c, i) => (
            <PageCard
              key={c.key}
              card={c}
              number={i + 1}
              total={cards.length}
              problem={problems[i]}
              locked={busy}
              onMove={(by) => move(c.key, by)}
              onRotate={() => rotate(c.key)}
              onRemove={() => remove(c)}
            />
          ))}
        </ol>
      )}

      {cards.some((c) => c.word) && (
        <p className="text-sm text-slate-700" data-testid="word-note">
          Check that these pages look right. Your teacher marks them, and can also open your Word file.
        </p>
      )}

      {blocking > 0 && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" data-testid="retake-tip">
          {RETAKE_TIP}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-4">
        <button type="button" className={primaryButtonClass} disabled={!canHandIn} onClick={handIn_} aria-describedby={why ? `${statusId}-why` : undefined} data-testid="hand-in-submit">
          {handingIn ? "Handing in…" : count === 0 ? "Hand in" : `Hand in ${count} ${count === 1 ? "page" : "pages"}${team ? ` for ${team}` : ""}`}
        </button>
        {why && (
          <p id={`${statusId}-why`} className="text-sm text-slate-700" data-testid="hand-in-why">
            {why}
          </p>
        )}
        {!why && count > 0 && <p className="text-sm text-slate-600">Nothing is handed in until you press it.</p>}
      </div>
      {notMine && <SomeoneElse so="this wasn’t handed in" then="hand it in again" mine="page" />}
      {handInError && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {handInError}
        </p>
      )}
    </section>
  );
}

function PageCard({
  card,
  number,
  total,
  problem,
  locked,
  onMove,
  onRotate,
  onRemove,
}: {
  card: Card;
  number: number;
  total: number;
  problem: PageProblem;
  locked: boolean;
  onMove: (by: -1 | 1) => void;
  onRotate: () => void;
  onRemove: () => void;
}) {
  const bad = problem !== null || card.state === "error";
  const button = "rounded-md px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-500";
  return (
    <li
      className={`flex flex-col overflow-hidden rounded-lg border-2 bg-white ${bad ? "border-red-500" : "border-slate-200"}`}
      data-testid="draft-page"
      data-state={card.state}
      data-problem={problem ?? ""}
    >
      <div className="relative flex aspect-square items-center justify-center overflow-hidden bg-slate-100">
        {card.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- a signed or local link to the student's own photo
          <img
            src={card.thumbUrl}
            alt={`Page ${number}`}
            className="max-h-full max-w-full object-contain transition-transform"
            style={{ transform: `rotate(${card.rotation}deg)` }}
          />
        ) : (
          <span className="text-xs text-slate-500">{card.state === "error" ? "" : "Preparing…"}</span>
        )}
        {(card.state === "uploading" || card.state === "retrying" || card.state === "preparing") && (
          <span className="absolute inset-x-0 bottom-0 bg-white/90 px-2 py-1 text-center text-xs text-slate-700">
            {card.state === "retrying" ? "Retrying…" : card.state === "preparing" ? "Checking…" : "Uploading…"}
          </span>
        )}
      </div>
      <div className="space-y-1 px-2 py-2">
        <p className="text-sm font-medium text-slate-900">
          Page {number}
          <span className="ml-1 text-xs font-normal text-slate-500">· {card.word ? "Word file" : SOURCE_LABELS[card.source]}</span>
        </p>
        {problem && (
          <p className="text-xs font-medium text-red-700" data-testid="page-problem">
            {problemText(problem, number)}.
          </p>
        )}
        {card.state === "error" && (
          <p className="text-xs font-medium text-red-700" role="alert">
            {card.error === HEIC_MESSAGE ? HEIC_MESSAGE : card.error}
          </p>
        )}
        <div className="flex flex-wrap gap-1">
          <button type="button" id={`page-${card.key}-up`} className={button} disabled={locked || number === 1 || card.state !== "saved"} onClick={() => onMove(-1)} aria-label={`Move page ${number} earlier`}>
            ← Move
          </button>
          <button type="button" id={`page-${card.key}-down`} className={button} disabled={locked || number === total || card.state !== "saved"} onClick={() => onMove(1)} aria-label={`Move page ${number} later`}>
            Move →
          </button>
          <button type="button" className={button} disabled={locked || card.state !== "saved"} onClick={onRotate} aria-label={`Turn page ${number}`} data-testid="page-rotate">
            ⟳ Turn
          </button>
          <button
            type="button"
            className={`${button} text-red-700`}
            disabled={card.state === "uploading" || card.state === "retrying" || card.state === "preparing"}
            onClick={onRemove}
            aria-label={`Remove page ${number}`}
            data-testid="page-remove"
          >
            Remove
          </button>
        </div>
      </div>
    </li>
  );
}

// ---------------------------------------------------------------------------
// The receipt

function Receipt({ handIn, studentId, version, closed, earlier }: { handIn: MyHandIn; studentId: string; version: HandedInVersion; closed: boolean; earlier: HandedInVersion[] }) {
  // Until this version is graded, the newest earlier score still counts.
  const own = handIn.selfScoring?.versionId === version.id ? handIn.selfScoring : null;
  const counting = version.feedback ? null : (earlier.find((v) => v.feedback && v.feedback.total !== null) ?? null);
  const sent = handIn.group?.handedIn ?? null;
  const others = handIn.group?.others ?? [];
  const router = useRouter();
  const [again, startAgain] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Refused by the check of who is signed in.
  const [notMine, setNotMine] = useState(false);
  const asked = useRef(false);
  // The PDF wasn't made when it was handed in: try again once from here.
  useEffect(() => {
    if (version.stitch === "done" || version.stitchTries >= 5 || asked.current) return;
    asked.current = true;
    void retryHandInStitch(version.id).then(
      (r) => {
        if (r.done) router.refresh();
      },
      () => {},
    );
  }, [version, router]);

  return (
    <section aria-labelledby="receipt-heading" className="space-y-4" data-testid="hand-in-receipt">
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
        <h2 id="receipt-heading" className="text-lg font-semibold text-emerald-900">
          ✓ Handed in{sent && ` for ${sent.for}`}
        </h2>
        <p className="text-sm text-emerald-900" data-testid="receipt-line">
          {sent ? `By ${sent.byMe ? "you" : sent.by},` : "Handed in"} <LocalTime value={version.handedInAt} /> · {version.pageCount} {version.pageCount === 1 ? "page" : "pages"} ·{" "}
          {version.late ? <span className="tag-late">Late</span> : "On time"}
          {version.version > 1 && ` · version ${version.version}`}
        </p>
        {version.feedback ? (
          <div data-testid="receipt-score">
            <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{scoreText(version.feedback)}</p>
            {version.feedback.total === null && <p className="text-sm text-slate-700">This one is for feedback. It doesn’t count in your grade.</p>}
          </div>
        ) : (
          <p className="mt-1 text-sm text-slate-700" data-testid="receipt-score">
            {handIn.feedbackFailed
              ? "Your score couldn’t be loaded just now. Reload the page to try again."
              : "Not scored yet. You’ll see your score here when your teacher shares it."}
            {counting?.feedback && (
              <>
                {" "}
                Until then, your score from version {counting.version} counts: {scoreText(counting.feedback)}.
              </>
            )}
          </p>
        )}
      </div>

      {!closed && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={again}
            onClick={() =>
              startAgain(async () => {
                setError(null);
                const r = await startHandInAgain(handIn.assignmentId, studentId).catch((): HandedIn => ({ error: LOST }));
                setNotMine(r.someoneElse === true);
                if (r.error && !r.someoneElse) setError(r.error);
              })
            }
            data-testid="hand-in-again"
          >
            {again ? "Starting…" : sent ? "Hand in a newer version" : "Hand in again"}
          </button>
          <p className="text-sm text-slate-600">
            {handIn.closeAt ? (
              <>
                Until <LocalTime value={handIn.closeAt} />.{" "}
              </>
            ) : null}
            {sent && others.length > 0 && `${nameList(others.map(firstNameOf))} ${others.length === 1 ? "sees" : "see"} this too, and any of you can hand in a newer version. `}
            This one is kept; your teacher grades the newest.
          </p>
          {error && (
            <p role="alert" className="w-full text-sm text-red-700">
              {error}
            </p>
          )}
          {notMine && (
            <div className="w-full">
              <SomeoneElse so="nothing was started" then={`press ${sent ? "Hand in a newer version" : "Hand in again"}`} mine="page" />
            </div>
          )}
        </div>
      )}

      {own?.open && <SelfScore key={version.id} scoring={own} />}

      {version.feedback ? (
        <FeedbackView
          feedback={version.feedback}
          versionId={version.id}
          version={version.version}
          pdfUrl={version.pdfUrl}
          pageCount={version.pageCount}
          title={handIn.title}
        />
      ) : (
      <section aria-labelledby="teacher-sees" className="space-y-2">
        <h3 id="teacher-sees" className="text-sm font-semibold text-slate-900">
          What your teacher sees
        </h3>
        {version.pdfUrl ? (
          <div className="mx-auto max-w-2xl">
            <PdfPages url={version.pdfUrl} pageCount={version.pageCount} label={`${handIn.title}, ${version.pageCount} pages`} />
          </div>
        ) : (
          <div className="mx-auto max-w-2xl space-y-3" data-testid="receipt-photos">
            <p className="text-sm text-slate-600">Your teacher can see these pages now. The PDF of them is still being made.</p>
            {version.pages.map((p, i) =>
              p.kind === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element -- a signed link to the student's own photo
                <img key={i} src={p.url} alt={`Page ${i + 1}`} className="w-full rounded-md border border-slate-200" style={{ transform: `rotate(${p.rotation}deg)` }} />
              ) : (
                <PdfPages key={i} url={p.url} pageCount={1} label={`Page ${i + 1}`} />
              ),
            )}
          </div>
        )}
      </section>
      )}
      {own && !own.open && <SelfScore key={version.id} scoring={own} />}
    </section>
  );
}

function EarlierVersions({ handIn, versions }: { handIn: MyHandIn; versions: HandedInVersion[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section aria-labelledby="earlier-heading" className="space-y-2" data-testid="earlier-versions">
      <h2 id="earlier-heading" className="text-sm font-semibold text-slate-900">
        Handed in before
      </h2>
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-sm">
        {versions.map((v) => (
          <li key={v.id} className="space-y-3 px-3 py-2" data-testid="earlier-version">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Version {v.version} · <LocalTime value={v.handedInAt} /> · {v.pageCount} {v.pageCount === 1 ? "page" : "pages"} · {v.late ? "Late" : "On time"}
                {v.feedback && <span className="font-semibold text-slate-900"> · {scoreText(v.feedback)}</span>}
              </span>
              <span className="flex flex-wrap items-center gap-3">
                {v.feedback && (
                  <button
                    type="button"
                    className="font-medium text-brand-700 hover:underline"
                    aria-expanded={open === v.id}
                    onClick={() => setOpen(open === v.id ? null : v.id)}
                    data-testid="earlier-feedback-toggle"
                  >
                    {open === v.id ? "Hide comments" : `Comments (${v.feedback.marks.filter((m) => m.kind === "comment").length})`}
                  </button>
                )}
                {v.pdfUrl ? (
                  <a href={v.pdfUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">
                    Open PDF
                  </a>
                ) : (
                  <span className="text-slate-500">PDF not ready</span>
                )}
              </span>
            </div>
            {v.feedback && open === v.id && (
              <FeedbackView feedback={v.feedback} versionId={v.id} version={v.version} pdfUrl={v.pdfUrl} pageCount={v.pageCount} title={handIn.title} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
