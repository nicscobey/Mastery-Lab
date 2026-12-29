"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "@/app/ui/pop-up";
import { OverPage } from "@/app/ui/over-page";
import { HELP_MOST, QUESTION_NOTE_MOST, browserText } from "@/lib/help";
import { questionTeacher, reportQuestion, sendHelp, type HelpWork } from "@/lib/help-actions";

// Help while a student works (docs/help-design.md §4): a question goes to
// their teacher, and STEMwise not working goes to the people who run it. The
// panel is drawn inside the page's own work area, so it shows in full screen,
// and nothing about it counts as leaving. No picture here: it could show the
// questions.

const LOST = "That didn’t send. Check your connection, then try again.";

export function QuestionHelp({
  work,
  what,
  questions,
  current,
  title,
  container,
}: {
  work: HelpWork;
  /** What they'd go back to. */
  what: "quiz" | "test" | "practice";
  /** What they can ask about: the questions on screen (a card, in practice), or none (nothing is open yet). `number`: null in practice. */
  questions: { id: string; number: number | null }[];
  /** The question they're looking at, asked when Help opens. */
  current?: () => string | null;
  title: string;
  container: React.RefObject<HTMLElement | null>;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [about, setAbout] = useState<"question" | "app">("question");
  /** The question it's about, kept if the practice moves on to the next one. */
  const [asked, setAsked] = useState<{ id: string; number: number | null } | null>(null);
  const [teacher, setTeacher] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<"question" | "app" | null>(null);
  const open = target !== null;
  const toTeacher = about === "question" && asked !== null;
  const who = teacher ?? "Your teacher";
  const timed = what !== "practice";

  useEffect(() => {
    if (open) heading.current?.focus({ preventScroll: true });
  }, [open, sent]);

  const start = () => {
    const looking = current?.();
    const now = questions.find((q) => q.id === looking) ?? questions[0] ?? null;
    // Something half written stays about the question it was about.
    if (!body.trim() || !asked) {
      setAsked(now);
      setAbout(now ? "question" : "app");
    }
    setSent(null);
    setError(null);
    setTarget(container.current);
    if (!teacher) void questionTeacher(work).then(setTeacher, () => {});
  };
  const close = () => {
    setTarget(null);
    button.current?.focus({ preventScroll: true });
  };

  async function send() {
    if (!body.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const r = toTeacher
        ? await reportQuestion(work, asked.id, body.trim())
        : await sendHelp({
            kind: "broken",
            body: body.trim(),
            pagePath: window.location.pathname,
            pageTitle: `${title} (during the ${what})`,
            browser: browserText(navigator.userAgent, navigator.maxTouchPoints > 1),
            screen: `${window.innerWidth} × ${window.innerHeight}`,
            picture: null,
          });
      if (r.error) setError(r.error);
      else {
        setSent(toTeacher ? "question" : "app");
        setBody("");
      }
    } catch {
      setError(LOST);
    } finally {
      setSending(false);
    }
  }

  const choice = (value: "question" | "app", words: React.ReactNode, to: string) => (
    <label className="flex items-start gap-3">
      <input type="radio" name={`${id}-about`} className="mt-0.5" checked={about === value} onChange={() => setAbout(value)} />
      <span>
        <span className="block font-medium text-slate-900">{words}</span>
        <span className="block text-slate-600">{to}</span>
      </span>
    </label>
  );

  return (
    <>
      <button ref={button} type="button" className="btn btn-plain" aria-expanded={open} aria-controls={open ? id : undefined} data-testid="question-help-button" onClick={() => (open ? close() : start())}>
        Help
      </button>
      {target &&
        createPortal(
          <section
            id={id}
            aria-label="Help"
            data-testid="question-help"
            data-own-panel=""
            className="panel paper fixed top-16 right-3 left-3 z-[105] max-h-[calc(100dvh-5rem)] overflow-y-auto shadow-xl select-text sm:left-auto sm:w-[350px] sideways:top-2 sideways:max-h-[calc(100dvh-1rem)]"
            // Their own words are theirs to copy and move, and none of it is reported.
            onCopy={(e) => e.stopPropagation()}
            onCut={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.stopPropagation()}
            onDragStart={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              close();
            }}
          >
            <header className="bar sticky top-0 z-10 flex items-center justify-between gap-3 py-1 pr-2 pl-4">
              <h2 ref={heading} tabIndex={-1} className="text-lg font-bold outline-none">
                Help
              </h2>
              <button type="button" aria-label="Close Help" className="pop-up-close" onClick={close}>
                <CloseIcon />
              </button>
              <OverPage />
            </header>
            {sent ? (
              <div className="px-4 py-4 text-sm">
                <div role="status">
                  <p className="text-lg font-bold text-navy">Sent</p>
                  <p className="mt-1 text-slate-700">
                    {sent === "app" ? `Thank you. Keep going with your ${what}.` : timed ? `${who} will see it. Pick your best answer and keep going.` : `${who} will see it. Keep going with your practice.`}
                  </p>
                </div>
                <button type="button" className="btn btn-main mt-3" onClick={close}>
                  Back to the {what}
                </button>
              </div>
            ) : (
              <form
                className="space-y-3 px-4 py-4 text-sm"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send();
                }}
              >
                {asked ? (
                  <fieldset className="space-y-2">
                    <legend className="mb-1.5 font-semibold text-slate-900">What’s it about?</legend>
                    {choice("question", asked.number === null ? "This question" : `Question ${asked.number}`, `Goes to ${teacher ?? "your teacher"}`)}
                    {about === "question" && questions.length > 1 && (
                      <label className="ml-8 flex items-center gap-2 text-slate-900">
                        Another question
                        <select className="box-input px-2" value={asked.id} onChange={(e) => setAsked(questions.find((q) => q.id === e.target.value) ?? asked)}>
                          {questions.map((q) => (
                            <option key={q.id} value={q.id}>
                              {q.number}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {choice("app", "STEMwise isn’t working", "Goes to the people who run it")}
                  </fieldset>
                ) : (
                  <p className="text-slate-900">Is STEMwise not working? Say so here. It goes to the people who run it.</p>
                )}
                <div>
                  <label htmlFor={`${id}-text`} className="font-semibold text-slate-900">
                    What’s wrong?
                  </label>
                  <textarea
                    id={`${id}-text`}
                    rows={3}
                    maxLength={toTeacher ? QUESTION_NOTE_MOST : HELP_MOST}
                    className="box-input mt-1 block w-full resize-y px-3 py-2"
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                  />
                </div>
                {timed && <p className="text-slate-700">Your time keeps running. Using Help doesn’t count as leaving the {what}.</p>}
                {error && (
                  <p role="alert" className="text-red-800">
                    {error}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn btn-plain" onClick={close}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-main" disabled={!body.trim() || sending} aria-busy={sending}>
                    {sending ? "Sending…" : "Send"}
                  </button>
                </div>
              </form>
            )}
          </section>,
          target,
        )}
    </>
  );
}
