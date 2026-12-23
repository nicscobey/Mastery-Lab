"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PopUp } from "@/app/ui/pop-up";
import { askStudentView, goTo, isLeaving, setLeaving, takeWords } from "@/app/ui/student-view-link";
import {
  parseCookies,
  pathAfterSwitch,
  periodName,
  resetSentence,
  VIEW_CHANNEL,
  viewFrom,
  type StudentView,
  type TestStudentWork,
} from "@/lib/student-view";

// Student view's frame and bar, and what the browser's other tabs show while
// it's on (docs/student-view-design.md). On every signed-in page, always in
// the same box: practice and assessments report anything new that appears
// directly under <body>, and this isn't one.

const NOT_LEFT = "Student view didn't close. Try again.";

async function leave(back: string): Promise<string | null> {
  setLeaving(true);
  const left = await askStudentView<{ to: string }>({ do: "leave" }, NOT_LEFT);
  // Nothing left to leave (it ended by itself): the page it was opened from.
  if ("error" in left && viewFrom(parseCookies(document.cookie))) {
    setLeaving(false);
    return left.error;
  }
  goTo("error" in left || left.to === "/" ? back : left.to, "You left student view.");
  return null;
}

export function StudentViewHost({ view }: { view: StudentView | null }) {
  // As this page was loaded. Entering, leaving and switching all load a new page.
  const [mine] = useState(view);
  const [now, setNow] = useState<{ view: StudentView | null } | null>(null);
  const [said, setSaid] = useState("");

  useEffect(() => {
    // A moment later, so a screen reader hears the change.
    const timer = setTimeout(() => {
      // Already on the way to another page: the words waiting are that page's.
      if (isLeaving()) return;
      const words = takeWords();
      if (words) setSaid(mine ? `${words} You're the Test student in ${periodName(mine)}.` : words);
    }, 300);
    return () => clearTimeout(timer);
  }, [mine]);

  useEffect(() => {
    const check = () => {
      if (isLeaving()) return;
      const current = viewFrom(parseCookies(document.cookie));
      setNow(current?.periodId === mine?.periodId ? null : { view: current });
    };
    // Shown again by the Back button: whatever this page was doing is over.
    const shown = (e: PageTransitionEvent) => {
      if (e.persisted) setLeaving(false);
      check();
    };
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(VIEW_CHANNEL);
    channel?.addEventListener("message", check);
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", shown);
    document.addEventListener("visibilitychange", check);
    // It can also end by itself, on a page left open.
    const timer = setInterval(check, 15_000);
    const first = setTimeout(check, 0);
    return () => {
      clearTimeout(first);
      channel?.close();
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", shown);
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
    };
  }, [mine]);

  return (
    <>
      {/* Read out, but not a "status": pages look for their own. */}
      <p aria-live="polite" className="sr-only" data-testid="student-view-said">
        {said}
      </p>
      {mine && <Bar view={mine} said={said} />}
      {now && <OtherTab key={now.view?.periodId ?? "none"} mine={mine} now={now.view} />}
    </>
  );
}

function Bar({ view, said }: { view: StudentView; said: string }) {
  const frame = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<"switch" | "leave" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const closeReset = useCallback(() => setAsking(false), []);
  const period = periodName(view);

  // In the browser's top layer, so it also shows over a full-screen page.
  // Going full screen puts that page on top, and Chrome then ignores clicks on
  // everything outside it: the bar moves inside it, and back when it ends.
  useEffect(() => {
    const el = frame.current;
    if (!el || typeof el.showPopover !== "function") return;
    const home = el.parentElement!;
    const next = el.nextSibling;
    const place = (full: Element | null) => {
      // A video or another site's frame can't hold it: there it only shows on top.
      const inside = full && full !== document.documentElement && !full.matches("iframe, video, canvas, img") ? full : null;
      if (inside) {
        if (el.parentElement !== inside) inside.prepend(el);
      } else if (el.parentElement !== home) {
        home.insertBefore(el, next?.parentNode === home ? next : null);
      }
    };
    const show = () => {
      // Moving or hiding it would drop the keyboard's place in it.
      const from = el.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
      if (el.isConnected && el.matches(":popover-open")) el.hidePopover();
      place(document.fullscreenElement);
      if (!el.isConnected) return;
      el.showPopover();
      from?.focus();
    };
    show();
    document.addEventListener("fullscreenchange", show);
    return () => {
      document.removeEventListener("fullscreenchange", show);
      place(null);
    };
  }, []);

  const closeMenus = () => frame.current?.querySelectorAll("details[open]").forEach((d) => d.removeAttribute("open"));

  async function switchTo(id: string, label: string) {
    closeMenus();
    if (id === view.periodId || busy) return;
    setError(null);
    setBusy("switch");
    setLeaving(true);
    const moved = await askStudentView<{ ok: true }>({ do: "switch", periodId: id }, "That period didn't open. Try again.");
    if ("error" in moved) {
      setLeaving(false);
      setBusy(null);
      setError(moved.error);
      return;
    }
    goTo(pathAfterSwitch(window.location.pathname, view.courseId), `Switched to ${label}.`);
  }
  async function goBack() {
    closeMenus();
    setError(null);
    setBusy("leave");
    const trouble = await leave(view.back);
    if (trouble) {
      setBusy(null);
      setError(trouble);
    }
  }
  const ask = () => {
    closeMenus();
    setAsking(true);
  };

  const periods = view.periods.map((p) => (
    <button key={p.id} type="button" className="menu-item" aria-current={p.id === view.periodId || undefined} onClick={() => void switchTo(p.id, p.label)}>
      <span aria-hidden="true" className="w-4">
        {p.id === view.periodId ? "✓" : ""}
      </span>
      {p.label}
    </button>
  ));
  // One period: nothing to switch to.
  const canSwitch = view.periods.length > 1;
  const leaveWords = busy === "leave" ? "Leaving…" : "Leave student view";

  return (
    <>
      <div ref={frame} popover="manual" className="student-frame" data-testid="student-view">
        <section aria-label="Student view" className="bar student-bar" data-testid="student-view-bar">
          <p className="student-bar-words">
            <span className="max-sm:hidden">
              Student view: you&rsquo;re the Test student in <strong>{period}</strong>
            </span>
            <span className="sm:hidden">
              Student view · <strong>{period}</strong>
            </span>
            {error ? (
              <span role="alert" className="student-bar-note" data-testid="student-view-error">
                {error}
              </span>
            ) : (
              /cleared/.test(said) && <span className="student-bar-note">{said.split(". ")[0]}.</span>
            )}
          </p>
          <div className="flex shrink-0 items-center gap-2 max-sm:hidden">
            {canSwitch && (
              <details className="relative">
                <summary className="btn btn-plain list-none" aria-disabled={busy !== null || undefined}>
                  {busy === "switch" ? "Switching…" : "Switch period"}
                </summary>
                <div className="menu paper student-bar-menu">{periods}</div>
              </details>
            )}
            <button type="button" className="btn btn-plain" disabled={busy !== null} onClick={ask}>
              Reset
            </button>
            <button type="button" className="btn btn-main" disabled={busy !== null} aria-busy={busy === "leave"} onClick={() => void goBack()}>
              {leaveWords}
            </button>
          </div>
          <details className="relative shrink-0 sm:hidden">
            <summary className="btn btn-main list-none">{busy === "leave" ? "Leaving…" : busy === "switch" ? "Switching…" : "Options"}</summary>
            <div className="menu paper student-bar-menu">
              {canSwitch && (
                <>
                  <p className="px-3 pt-1 text-sm font-semibold text-slate-600">Switch period</p>
                  {periods}
                  <div role="separator" className="my-1.5 border-t-[1.5px] border-slate-200" />
                </>
              )}
              <button type="button" className="menu-item" disabled={busy !== null} onClick={ask}>
                Reset
              </button>
              <button type="button" className="menu-item" disabled={busy !== null} onClick={() => void goBack()}>
                {leaveWords}
              </button>
            </div>
          </details>
        </section>
      </div>
      {asking && <ResetQuestion view={view} onClose={closeReset} />}
    </>
  );
}

function ResetQuestion({ view, onClose }: { view: StudentView; onClose: () => void }) {
  const period = periodName(view);
  const [work, setWork] = useState<{ work: TestStudentWork | null } | { error: string } | null>(null);
  const [busy, setBusy] = useState<"one" | "all" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Starts on Cancel, so a stray Enter clears nothing.
    cancel.current?.focus();
    let gone = false;
    void askStudentView<{ work: TestStudentWork | null }>({ do: "work" }, "What it has done couldn't be loaded.").then((r) => {
      if (!gone) setWork(r);
    });
    return () => {
      gone = true;
    };
  }, []);

  async function clear(all: boolean) {
    setError(null);
    setBusy(all ? "all" : "one");
    const done = await askStudentView<{ ok: true }>(
      { do: "reset", periodIds: all ? view.periods.map((p) => p.id) : [view.periodId] },
      "Nothing was cleared. Try again.",
    );
    if ("error" in done) {
      setBusy(null);
      setError(done.error);
      return;
    }
    // Work that was open is gone: from its page, back to the class.
    goTo(pathAfterSwitch(window.location.pathname, view.courseId), all ? "All periods cleared." : `${period} cleared.`);
  }

  const lines = !work ? "Checking what it has done…" : "error" in work ? work.error : resetSentence(work.work);
  return (
    <PopUp
      title="Reset the Test student?"
      size="question"
      role="alertdialog"
      describedBy="student-reset"
      onClose={() => busy === null && onClose()}
      testId="student-reset"
      strip={
        <>
          <button ref={cancel} type="button" className="btn btn-plain" disabled={busy !== null} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-danger" disabled={busy !== null} aria-busy={busy === "one"} onClick={() => void clear(false)}>
            {busy === "one" ? "Clearing…" : `Clear ${period}`}
          </button>
          {view.periods.length > 1 && (
            <button type="button" className="btn btn-remove" disabled={busy !== null} aria-busy={busy === "all"} onClick={() => void clear(true)}>
              {busy === "all" ? "Clearing…" : "Clear all periods"}
            </button>
          )}
        </>
      }
    >
      <div id="student-reset" className="space-y-2 text-base">
        <p>Clear everything the Test student has done in {period}?</p>
        <p aria-live="polite" data-testid="student-reset-work">
          {lines}
        </p>
        <p>Your students&rsquo; work isn&rsquo;t touched. This can&rsquo;t be undone.</p>
        {error && (
          <p role="alert" className="font-semibold text-red-700">
            {error}
          </p>
        )}
      </div>
    </PopUp>
  );
}

/** A tab loaded before student view started, moved or ended. Nothing on it is lost: it waits underneath. */
function OtherTab({ mine, now }: { mine: StudentView | null; now: StudentView | null }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);

  /** Leaves from here: this page stays exactly as it was. */
  async function leaveHere() {
    setError(null);
    setBusy(true);
    const left = await askStudentView<{ to: string }>({ do: "leave" }, NOT_LEFT);
    if ("error" in left && viewFrom(parseCookies(document.cookie))) {
      setBusy(false);
      setError(left.error);
      return;
    }
    // This tab and the others look again, and this closes.
    const channel = new BroadcastChannel(VIEW_CHANNEL);
    channel.postMessage("changed");
    channel.close();
  }

  const started = !mine && now;
  const title = started ? "You're in student view" : now ? `Student view moved to ${periodName(now)}` : "Student view has ended";
  return (
    <dialog
      ref={ref}
      className="pop-up paper max-w-[480px]"
      aria-labelledby="student-other-tab"
      data-testid="student-view-other-tab"
      onCancel={(e) => e.preventDefault()}
      onClose={(e) => e.currentTarget.isConnected && e.currentTarget.showModal()}
    >
      <div className="bar pop-up-title">
        <h2 id="student-other-tab" className="min-h-11 content-center text-xl font-bold">
          {title}
        </h2>
      </div>
      <div className="pop-up-body">
        <p className="text-base">
          {started
            ? `You're the Test student in ${periodName(now)} in this browser, so this page is waiting. Nothing on it is lost.`
            : now
              ? "This page was open for another period. Load it again to carry on."
              : "You're back in your own account."}
        </p>
        {error && (
          <p role="alert" className="mt-2 font-semibold text-red-700">
            {error}
          </p>
        )}
      </div>
      <div className="pop-up-strip">
        {started ? (
          <button type="button" className="btn btn-main" disabled={busy} aria-busy={busy} onClick={() => void leaveHere()}>
            {busy ? "Leaving…" : "Leave student view"}
          </button>
        ) : now ? (
          <button type="button" className="btn btn-main" onClick={() => window.location.assign(pathAfterSwitch(window.location.pathname, now.courseId))}>
            Load the page again
          </button>
        ) : (
          <button type="button" className="btn btn-main" onClick={() => window.location.assign(mine?.back ?? "/")}>
            Back to my page
          </button>
        )}
      </div>
    </dialog>
  );
}
