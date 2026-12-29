"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { forgetFinishedTours } from "@/app/ui/guided-tour";
import { CoverPicture } from "@/app/ui/help/cover-picture";
import { HelpKindIcon, HelpTag } from "@/app/ui/help/note-parts";
import { onOpenHelp, type HelpView } from "@/app/ui/help/open-help";
import { finishedPicture, pictureOfPage, type CoverBox } from "@/app/ui/help/page-picture";
import { homeLink } from "@/app/ui/home/panels";
import { PostedAt } from "@/app/ui/home/times";
import { HelpIcon } from "@/app/ui/icons";
import { CloseIcon } from "@/app/ui/pop-up";
import { OverPage } from "@/app/ui/over-page";
import { HELP_ASK, HELP_KINDS, HELP_MOST, STATUS_WORD, browserText, pageName, type HelpKind, type MyHelpNote } from "@/lib/help";
import { sendHelp } from "@/lib/help-actions";
import { PictureError, pictureFileProblem } from "@/lib/picture-shrink";
import { createClient } from "@/lib/supabase/client";
import { resetTutorials } from "@/lib/tutorial-actions";

// Help (docs/help-design.md): a button at the bottom of the menu on
// computers, a ? in the bar on phones, and the panel it opens beside the
// page, so what went wrong is still there to look at while writing.

export type HelpPerson = {
  id: string;
  /** What Help says to them. */
  as: "student" | "teacher" | "observer" | "office";
};

const BUCKET = "help-pictures";
const LOST = "That didn’t send. Check your connection, then try again.";
type View = "start" | "write" | "sent" | "mine";
type Picture = { file: File; url: string; boxes: CoverBox[] };
type Page = { path: string; name: string };

const pageNow = (): Page => ({ path: window.location.pathname + window.location.search, name: pageName(document.title) });

export function HelpButton({ person, bar = false, className }: { person: HelpPerson; bar?: boolean; className: string }) {
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("start");
  const [kind, setKind] = useState<HelpKind>("broken");
  const [body, setBody] = useState("");
  /** The page it's about: where they were when they started writing. */
  const [page, setPage] = useState<Page | null>(null);
  const [wantsPicture, setWantsPicture] = useState(false);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [pictureProblem, setPictureProblem] = useState<string | null>(null);
  const [covering, setCovering] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mine, setMine] = useState<MyHelpNote[] | null>(null);
  const [mineFailed, setMineFailed] = useState(false);
  const [tips, setTips] = useState<string | null>(null);

  const loadMine = useCallback(async () => {
    try {
      const r = await fetch("/api/help");
      if (!r.ok) throw new Error("help");
      setMine(((await r.json()) as { notes: MyHelpNote[] }).notes);
      setMineFailed(false);
    } catch {
      setMineFailed(true);
    }
  }, []);

  const write = (k: HelpKind) => {
    setKind(k);
    setPage(pageNow());
    setView("write");
    setError(null);
  };

  const show = useCallback(
    (v: HelpView | null) => {
      if (v === "start" || v === "mine") setView(v);
      else if (v) {
        setKind(v);
        setPage(pageNow());
        setView("write");
      }
      setError(null);
      setTips(null);
      setOpen(true);
      void loadMine();
    },
    [loadMine],
  );

  // Opened from somewhere else: the button for this screen's size answers.
  useEffect(
    () =>
      onOpenHelp((v) => {
        if (window.matchMedia("(min-width: 1024px)").matches === bar) return;
        // After the press that opened it, which would close it again.
        setTimeout(() => show(v), 0);
      }),
    [bar, show],
  );

  // Something half written stays open while they look around the page, and is
  // kept if they close it. Everything else closes on a press outside.
  const writing = view === "write";
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const to = e.target as Element;
      if (box.current?.contains(to) || (writing && !to.closest?.(".app-nav"))) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open, writing]);

  useEffect(() => {
    if (open) title.current?.focus();
  }, [open, view]);

  const pictureUrl = picture?.url;
  useEffect(() => () => void (pictureUrl && URL.revokeObjectURL(pictureUrl)), [pictureUrl]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  const keepPicture = (file: File) => {
    setPictureProblem(null);
    setPicture({ file, url: URL.createObjectURL(file), boxes: [] });
  };
  async function drawPage() {
    setDrawing(true);
    setPictureProblem(null);
    try {
      keepPicture(await pictureOfPage());
      // It's of this page, wherever they started.
      setPage(pageNow());
    } catch {
      setPictureProblem("This page couldn’t be turned into a picture. Take a screenshot, then choose it here.");
    } finally {
      setDrawing(false);
    }
  }

  const clear = () => {
    setBody("");
    setWantsPicture(false);
    setPicture(null);
    setPictureProblem(null);
  };

  async function send() {
    if (!body.trim() || sending) return;
    setSending(true);
    setError(null);
    const storage = createClient().storage.from(BUCKET);
    let path: string | null = null;
    try {
      if (wantsPicture && picture && kind !== "idea") {
        const p = await finishedPicture(picture.file, picture.boxes);
        path = `${person.id}/${crypto.randomUUID()}.${p.ext}`;
        const up = await storage.upload(path, p.blob, { contentType: p.type, upsert: false });
        if (up.error) {
          path = null;
          setError("The picture didn’t send. Try again, or take the picture off.");
          return;
        }
      }
      const at = page ?? pageNow();
      const r = await sendHelp({
        kind,
        body: body.trim(),
        pagePath: at.path,
        pageTitle: at.name,
        browser: browserText(navigator.userAgent, navigator.maxTouchPoints > 1),
        screen: `${window.innerWidth} × ${window.innerHeight}`,
        picture: path,
      });
      if (r.error) {
        if (path) void storage.remove([path]);
        setError(r.error);
        return;
      }
      clear();
      setView("sent");
      void loadMine();
    } catch (e) {
      if (path) void storage.remove([path]);
      setError(e instanceof PictureError ? e.message : LOST);
    } finally {
      setSending(false);
    }
  }

  async function tipsAgain() {
    const r = await resetTutorials().catch(() => ({ error: LOST }));
    if (!r.error) forgetFinishedTours();
    setTips(r.error ?? "Done. The tips will show again on Home, and the next time you practice.");
  }

  const ask = HELP_ASK[kind];
  const again = "inline-flex min-h-8 items-center text-sm font-medium text-slate-600 hover:underline";
  const back = (
    <button type="button" className={again} onClick={() => setView("start")}>
      ← Help
    </button>
  );
  const heading = (words: string) => <h3 className="text-base font-bold text-navy">{words}</h3>;
  const fileInput = (words: string) => (
    <label className="btn btn-small btn-plain cursor-pointer focus-within:outline-2 focus-within:outline-offset-2">
      {words}
      <input
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const problem = pictureFileProblem(file);
          if (problem) setPictureProblem(problem);
          else keepPicture(file);
        }}
      />
    </label>
  );

  return (
    <div
      ref={box}
      data-help
      onKeyDown={(e) => {
        if (open && !covering && e.key === "Escape") {
          e.stopPropagation();
          close();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label="Help"
        data-tour={bar ? "help-bar" : "nav-help"}
        className={className}
        onClick={() => (open ? close() : show(body.trim() ? null : "start"))}
      >
        <HelpIcon className={bar ? "size-6" : "size-5 shrink-0"} />
        {!bar && "Help"}
      </button>
      <section
        id={id}
        hidden={!open}
        aria-label="Help"
        data-testid="help-panel"
        className={`panel fixed z-40 overflow-y-auto shadow-xl ${
          bar
            ? "inset-x-0 top-14 max-h-[calc(100dvh-3.5rem-var(--student-bar,0px))] rounded-none sideways:top-0 sideways:max-h-[calc(100dvh-var(--student-bar,0px))]"
            : "bottom-[calc(0.75rem+var(--student-bar,0px))] left-[88px] max-h-[calc(100dvh-1.5rem-var(--student-bar,0px))] w-[400px]"
        }`}
      >
        <header className="bar sticky top-0 z-10 flex items-center justify-between gap-3 py-1 pr-2 pl-4">
          <h2 ref={title} tabIndex={-1} className="text-lg font-bold outline-none">
            Help
          </h2>
          <button type="button" aria-label="Close Help" className="pop-up-close" onClick={close}>
            <CloseIcon />
          </button>
          <OverPage />
        </header>

        {view === "start" && (
          <>
            <ul className="divide-y divide-slate-200 text-sm">
              {HELP_KINDS.map((k) => (
                <li key={k}>
                  <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50" onClick={() => write(k)}>
                    <span className="text-navy">
                      <HelpKindIcon kind={k} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-slate-900">{HELP_ASK[k].title}</span>
                      <span className="block text-slate-600">{HELP_ASK[k].about}</span>
                    </span>
                    <svg viewBox="0 0 16 16" className="size-4 shrink-0 text-slate-600" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m6 3.5 4.5 4.5L6 12.5" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
            {person.as === "student" && <p className="border-t border-itemline px-4 py-3 text-sm text-slate-700">Stuck on your work, or a question about a grade? Ask your teacher.</p>}
            <p className="flex flex-wrap justify-between gap-x-3 border-t border-itemline px-4 py-3 text-sm">
              <button type="button" className={`min-h-8 ${homeLink}`} onClick={() => setView("mine")}>
                What you’ve sent{mine ? ` (${mine.length})` : ""}
              </button>
              {(person.as === "student" || person.as === "teacher") && (
                <button type="button" className={`min-h-8 ${homeLink}`} onClick={() => void tipsAgain()}>
                  Show the tips again
                </button>
              )}
            </p>
            <p role="status" className={tips ? "border-t border-itemline px-4 py-3 text-sm text-slate-700" : "sr-only"}>
              {tips}
            </p>
          </>
        )}

        {view === "write" && (
          <form
            className="space-y-3 px-4 pt-2 pb-4 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <div>
              {back}
              {heading(ask.title)}
            </div>
            <div>
              <label htmlFor={`${id}-text`} className="font-semibold text-slate-900">
                {ask.ask}
              </label>
              <textarea id={`${id}-text`} rows={4} maxLength={HELP_MOST} className="box-input mt-1 block w-full resize-y px-3 py-2" placeholder={ask.hint} value={body} onChange={(e) => setBody(e.target.value)} />
            </div>
            {kind !== "idea" && (
              <div>
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={wantsPicture}
                    onChange={(e) => {
                      setWantsPicture(e.target.checked);
                      if (e.target.checked && !picture) void drawPage();
                    }}
                  />
                  <span className="font-medium text-slate-900">Add a picture of this page</span>
                </label>
                {wantsPicture && (
                  <div className="mt-2 space-y-2">
                    {drawing && (
                      <p role="status" className="text-slate-700">
                        Making the picture…
                      </p>
                    )}
                    {pictureProblem && (
                      <p role="alert" className="text-red-800">
                        {pictureProblem}
                      </p>
                    )}
                    {picture && !drawing && (
                      <>
                        <div className="relative h-[170px] overflow-hidden rounded-lg border border-itemline" data-testid="help-picture">
                          <div className="relative">
                            {/* eslint-disable-next-line @next/next/no-img-element -- made in this browser */}
                            <img src={picture.url} alt="The picture that will be sent" className="block w-full" />
                            {picture.boxes.map((b, i) => (
                              <span key={i} className="absolute rounded-sm bg-ink" style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%` }} />
                            ))}
                          </div>
                        </div>
                        {person.as === "teacher" && (
                          <p className="text-slate-900">
                            <strong>{picture.boxes.length > 0 ? "Check for student names." : "This picture may show student names."}</strong> Cover them, or send it without a picture.
                          </p>
                        )}
                      </>
                    )}
                    {!drawing && (
                      <div className="flex flex-wrap gap-2">
                        {picture && (
                          <button type="button" className="btn btn-small btn-plain" onClick={() => setCovering(true)}>
                            Cover part of it
                          </button>
                        )}
                        {fileInput(picture ? "Choose another picture" : "Choose a picture")}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            <div className="rounded-lg bg-slate-50 px-3 py-2 text-slate-700">
              <p className="font-semibold text-slate-900">Sent with it</p>
              <p>
                Your name, this page ({page?.name}), {open ? browserText(navigator.userAgent, navigator.maxTouchPoints > 1, true) : ""}, and the time.
              </p>
            </div>
            {error && (
              <p role="alert" className="text-red-800">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-plain"
                onClick={() => {
                  clear();
                  setView("start");
                  close();
                }}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-main" disabled={!body.trim() || sending || drawing} aria-busy={sending}>
                {sending ? "Sending…" : "Send"}
              </button>
            </div>
          </form>
        )}

        {view === "sent" && (
          <div className="px-4 py-5 text-sm">
            <div role="status">
              <p className="text-lg font-bold text-navy">Sent. Thank you!</p>
              <p className="mt-1 text-slate-700">{person.as === "observer" || person.as === "office" ? "Look here again to see what happens with it." : "News tells you when something happens with it."}</p>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className="btn btn-main" onClick={() => setView("mine")}>
                See what you’ve sent
              </button>
              <button type="button" className="btn btn-plain" onClick={() => setView("start")}>
                Send another
              </button>
            </div>
          </div>
        )}

        {view === "mine" && (
          <>
            <div className="border-b border-itemline px-4 pt-2 pb-2">
              {back}
              {heading("What you’ve sent")}
            </div>
            {!mine || mineFailed ? (
              <p role="status" className="px-4 py-3 text-sm text-slate-700">
                {mineFailed ? "This couldn’t be loaded. Check your connection, then open it again." : "Loading…"}
              </p>
            ) : mine.length === 0 ? (
              <p className="px-4 py-3 text-sm text-slate-700">Nothing yet.</p>
            ) : (
              <ul className="divide-y divide-slate-200 text-sm" data-testid="help-mine">
                {mine.map((n) => (
                  <li key={n.id} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 font-semibold break-words whitespace-pre-line text-slate-900">{n.body}</p>
                      <HelpTag>{STATUS_WORD[n.status]}</HelpTag>
                    </div>
                    <p className="mt-0.5 text-slate-600">
                      Sent <PostedAt at={n.sentAt} />
                    </p>
                    {n.reply && <p className="mt-1.5 break-words whitespace-pre-line text-slate-900">“{n.reply}”</p>}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
      {covering && picture && (
        <CoverPicture
          url={picture.url}
          boxes={picture.boxes}
          onClose={() => setCovering(false)}
          onUse={(boxes) => {
            setPicture({ ...picture, boxes });
            setCovering(false);
          }}
        />
      )}
    </div>
  );
}
