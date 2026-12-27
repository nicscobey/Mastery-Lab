"use client";

import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useInBrowser } from "@/app/ui/local-time";
import { OpenWorkContext, type OpenWork } from "@/app/ui/open-work";
import { PopUp } from "@/app/ui/pop-up";
import { changesText, countChanges, sameValue, sinceWhen, withEdit, WORK_NOUN, type HeldEdit, type OpenWorkKind } from "@/lib/open-work";
import { keepUnsavedEdits, openWorkVersion, saveOpenWork } from "@/lib/open-work-actions";
import type { OpenWorkState } from "@/lib/open-work-data";

// Save changes (docs/ux-principles.md §5). Around the editor of anything
// students can open: its fields hand their changes here instead of saving
// them, and a bar along the bottom saves them all at once, or cancels them.
// Drafts, and assigned work that hasn't opened, never show it. Leaving asks.
// If the browser closes first, the changes are kept and offered back here.

const KEEP_AFTER = 700;
const NOTICE_FOR = 6_000;
const NO_ANSWER = "The connection dropped. Your changes are still here. Save again.";
const UNSURE = "We couldn\u2019t tell if that saved. Check your connection, then save again.";
const WENT_THROUGH = "Your last save did go through before the connection dropped. This page shows what students see now.";
/** After a save with no answer: asking what's saved, until something answers. */
const LOOK_AGAIN = [1_000, 3_000, 5_000, 10_000, 20_000];
const NOT_CANCELED = "Couldn't reach STEMwise, so nothing was canceled. Check your connection, then try again.";
/** setTimeout can't wait longer than this. */
const LONGEST = 2 ** 31 - 1;

type Dialog = "changes" | "cancel" | "leave" | "newer" | null;
type Problem = { text: string; key: string | null; label: string | null; unsure?: boolean };
type Done = { text: string; note: string | null };

export function SaveChanges({
  courseId,
  kind,
  itemId,
  open: openNow,
  opensAt = null,
  who,
  work,
  children,
}: {
  courseId: string;
  kind: OpenWorkKind;
  itemId: string;
  /** Students can open it now. */
  open: boolean;
  /** When they first can, if that's still to come. */
  opensAt?: string | null;
  /** "Periods 2 and 3 see this now." */
  who: string;
  work: OpenWorkState;
  children: React.ReactNode;
}) {
  // It can open while the page is up.
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  useEffect(() => {
    if (!opensAt) return;
    const wait = Math.max(Date.parse(opensAt) - Date.now(), 0);
    if (wait > LONGEST) return;
    const timer = setTimeout(() => setOpenedAt(opensAt), wait);
    return () => clearTimeout(timer);
  }, [opensAt]);
  const open = openNow || (opensAt !== null && openedAt === opensAt);

  const router = useRouter();
  const [edits, setEdits] = useState<HeldEdit[]>(work.kept?.edits ?? []);
  /** The changes on this page were here before it opened (null: made, or saved, since). */
  const [keptAt, setKeptAt] = useState(work.kept?.at ?? null);
  const [since, setSince] = useState<Record<string, unknown>>({});
  const [remembered, setRemembered] = useState<Record<string, unknown>>({});
  const [round, setRound] = useState(0);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [saving, setSaving] = useState(false);
  const [canceling, setCanceling] = useState(false);
  /** Why the changes couldn't be canceled. */
  const [stuck, setStuck] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const dirty = edits.length > 0;
  const holding = open || dirty;

  // The work as this page has seen it: from the server, after a save here, or
  // asked for when a field saved itself just before it opened.
  const version = useRef<string | null>(work.kept?.version ?? work.version);
  const [fromServer, setFromServer] = useState(work.version);
  if (fromServer !== work.version) {
    setFromServer(work.version);
    setSince({});
  }
  /** The newest one this page knows of: what it loaded, or what its own save made. */
  const newest = useRef<string | null>(work.version);
  useEffect(() => {
    newest.current = work.version;
  }, [work.version]);
  useEffect(() => {
    // While changes wait, what they were made on stays, so another window's change is noticed.
    if (!dirty) version.current = newest.current;
  }, [work.version, dirty]);
  const currentVersion = useCallback(async () => {
    version.current ??= await openWorkVersion(kind, itemId);
    return version.current ?? "";
  }, [kind, itemId]);

  // Kept as they're made, so a closed browser loses nothing.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef<HeldEdit[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** What the kept copy may hold: changes count from when they're sent, none only once the server says so. */
  const onServer = useRef(edits);
  /** Keeps these in place of the last ones (none: clears the copy). Says what went wrong, if anything did. */
  const keep = useCallback(
    (next: HeldEdit[]) => {
      if (timer.current) clearTimeout(timer.current);
      waiting.current = null;
      if (next.length > 0) onServer.current = next;
      const sent = queue.current.then(async () => {
        const r = await keepUnsavedEdits(kind, itemId, next, next.length > 0 ? await currentVersion() : "");
        if (!r.error && next.length === 0) onServer.current = next;
        return r.error ?? null;
      });
      // Kept again with the next change; leaving asks meanwhile.
      queue.current = sent.catch(() => {});
      return sent;
    },
    [kind, itemId, currentVersion],
  );
  const keepNow = useCallback(() => {
    if (waiting.current) void keep(waiting.current).catch(() => {});
  }, [keep]);
  useEffect(() => {
    if (edits === onServer.current || (edits.length === 0 && onServer.current.length === 0 && !waiting.current)) return;
    if (edits.length > 0) void currentVersion().catch(() => {});
    waiting.current = edits;
    // None left (put back by hand): nothing warns before a reload now, so the copy goes at once.
    timer.current = setTimeout(keepNow, edits.length > 0 ? KEEP_AFTER : 0);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [edits, keepNow, currentVersion]);
  useEffect(() => {
    const hidden = () => document.visibilityState === "hidden" && keepNow();
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      keepNow();
    };
  }, [keepNow]);

  // Leaving ---------------------------------------------------------------------------
  const answer = useRef<((go: boolean) => void) | null>(null);
  const settle = useCallback((go: boolean) => {
    const say = answer.current;
    answer.current = null;
    // After the pop-up is gone and this page knows nothing is waiting.
    if (say) setTimeout(() => say(go), 0);
  }, []);
  const askToLeave = useCallback(() => {
    if (!dirty) return Promise.resolve(true);
    answer.current?.(false);
    setDialog("leave");
    return new Promise<boolean>((resolve) => {
      answer.current = resolve;
    });
  }, [dirty]);
  useLeaving(dirty, askToLeave);

  // The three things to do with them ------------------------------------------------------
  /**
   * Canceled changes leave the kept copy before they leave the page: once they
   * look canceled, a reload can't offer them again. Says why it couldn't.
   */
  const letGo = async (rest: HeldEdit[]) => {
    setCanceling(true);
    // Nothing of them was ever sent: there's no copy to wait for.
    const none = rest.length === 0 && onServer.current.length === 0;
    if (none) {
      if (timer.current) clearTimeout(timer.current);
      waiting.current = null;
    }
    const why = none ? null : await keep(rest).catch(() => NOT_CANCELED);
    setCanceling(false);
    return why;
  };
  const cancelAll = async () => {
    if (canceling || saving) return;
    setStuck(null);
    const why = await letGo([]);
    if (why) return setStuck(why);
    setEdits([]);
    setKeptAt(null);
    setProblem(null);
    setDialog(null);
    setRound((n) => n + 1);
    settle(true);
  };
  const cancelOne = async (key: string) => {
    if (canceling || saving) return;
    const why = await letGo(withEdit(edits, key, null));
    if (why) return setProblem((cur) => cur && { ...cur, text: why });
    setEdits((cur) => withEdit(cur, key, null));
    setProblem(null);
    setRound((n) => n + 1);
  };
  const save = async (anyway = false) => {
    if (saving || canceling || edits.length === 0) return;
    const sent = edits;
    setSaving(true);
    setProblem(null);
    if (dialog === "newer") setDialog(null);
    if (timer.current) clearTimeout(timer.current);
    waiting.current = null;
    setUnsure(false);
    setWentThrough(false);
    let result: Awaited<ReturnType<typeof saveOpenWork>>;
    try {
      await queue.current;
      result = await saveOpenWork(courseId, kind, itemId, sent.map(({ op, value, was }) => ({ op, value, ...(was !== undefined && { was }) })), await currentVersion(), anyway);
    } catch {
      setSaving(false);
      setDialog(null);
      settle(false);
      setUnsure(true);
      return setProblem({ text: UNSURE, key: null, label: null, unsure: true });
    }
    setSaving(false);
    if ("changed" in result) return setDialog("newer");
    if ("error" in result) {
      const at = result.at === null ? undefined : sent[result.at];
      setDialog(null);
      settle(false);
      return setProblem({ text: result.error, key: at?.key ?? null, label: at?.lines[0]?.label ?? null });
    }
    const { kept } = result;
    version.current = result.version;
    newest.current = result.version;
    onServer.current = [];
    const now = sent.map((e, at) => ({ key: e.key, sent: e.value, value: kept.find((k) => k.at === at)?.value ?? e.value }));
    setSince((cur) => ({ ...cur, ...Object.fromEntries(now.map((e) => [e.key, e.value])) }));
    // Typed again while it saved: that one still waits, on top of what was sent.
    setEdits((cur) =>
      cur.flatMap((e) => {
        const s = now.find((x) => x.key === e.key);
        if (!s) return [e];
        return sameValue(s.sent, e.value) ? [] : [{ ...e, ...(e.was !== undefined && { was: s.sent }), recount: true as const }];
      }),
    );
    setKeptAt(null);
    setDialog(null);
    setDone({ text: who, note: result.note });
    settle(true);
  };
  // No answer to a save: it may have gone through. Until that's known, nothing says it didn't. Then the page
  // gets what's saved now, so canceling, or putting something back by hand, starts from what students have.
  const [unsure, setUnsure] = useState(false);
  const [stale, setStale] = useState<string | null>(null);
  const here = work.version;
  useEffect(() => {
    if (!unsure) return;
    let next: ReturnType<typeof setTimeout>;
    let over = false;
    const look = async (tries: number) => {
      const now = await openWorkVersion(kind, itemId).catch(() => null);
      if (over) return;
      if (now === null) {
        next = setTimeout(() => void look(tries + 1), LOOK_AGAIN[Math.min(tries, LOOK_AGAIN.length - 1)]);
        return;
      }
      setUnsure(false);
      if (now === here) return setProblem((cur) => (cur?.unsure ? { ...cur, text: NO_ANSWER, unsure: false } : cur));
      setStale(here);
      router.refresh();
    };
    next = setTimeout(() => void look(1), LOOK_AGAIN[0]);
    return () => {
      over = true;
      clearTimeout(next);
    };
  }, [unsure, here, kind, itemId, router]);
  /** It did change: what's on the page is what's saved now, less whatever still waits. */
  const [wentThrough, setWentThrough] = useState(false);
  if (stale !== null && stale !== here) {
    setStale(null);
    setWentThrough(true);
    // Canceled, or put back by hand, before it was known.
    if (!dirty) setRound((n) => n + 1);
  }
  // Fields drop a change that turns out to be saved (useSettled in app/ui/open-work.tsx).
  if (wentThrough && !dirty) {
    setWentThrough(false);
    setProblem(null);
    setDone({ text: WENT_THROUGH, note: null });
  }
  useEffect(() => {
    // It goes away by itself, unless it says something to read.
    if (!done || done.note) return;
    const gone = setTimeout(() => setDone(null), NOTICE_FOR);
    return () => clearTimeout(gone);
  }, [done]);

  const put = useCallback((key: string, edit: HeldEdit | null) => {
    setDone(null);
    setEdits((cur) => withEdit(cur, key, edit));
  }, []);
  const savedSince = useCallback((key: string, value: unknown) => {
    version.current = null;
    newest.current = null;
    setSince((cur) => ({ ...cur, [key]: value }));
  }, []);
  const touched = useCallback(() => {
    version.current = null;
    newest.current = null;
  }, []);
  const startOver = useCallback(() => setRound((n) => n + 1), []);
  const remember = useCallback((key: string, next: (was: unknown) => unknown) => setRemembered((cur) => ({ ...cur, [key]: next(cur[key]) })), []);
  const context = useMemo<OpenWork>(
    () => ({ holding, edits, saving, put, since, savedSince, touched, startOver, askToLeave, remember, remembered, files: work.files }),
    [holding, edits, saving, put, since, savedSince, touched, startOver, askToLeave, remember, remembered, work.files],
  );

  const count = countChanges(edits);
  const words = changesText(count);
  const noun = WORK_NOUN[kind];
  const saveButton = (
    <button type="button" className="btn btn-main" disabled={saving || canceling} aria-busy={saving} onClick={() => void save()} data-testid="save-changes">
      {saving ? "Saving…" : "Save changes"}
    </button>
  );
  const close = () => {
    // It's being canceled: the answer is a moment away.
    if (canceling) return;
    setStuck(null);
    setDialog(null);
    settle(false);
  };
  const keepEditing = (label = "Keep editing") => (
    <button
      type="button"
      className="btn btn-plain"
      disabled={canceling}
      onClick={close}
      data-testid="keep-editing"
    >
      {label}
    </button>
  );

  return (
    <OpenWorkContext.Provider value={context}>
      <Fragment key={round}>{children}</Fragment>
      {dirty ? (
        <Bar tone="wait" testId="save-bar">
          <Waiting />
          <div className="save-bar-words">
            <strong data-testid="unsaved-count">
              {changesText(count).replace(" ", " unsaved ")}
              {keptAt && <KeptSince at={keptAt} />}
            </strong>
            {problem ? (
              <p className="save-bar-problem" role="alert" data-testid="save-problem">
                {!problem.unsure && "Nothing saved yet. "}
                {problem.label && <b>{problem.label}: </b>}
                {problem.text}
              </p>
            ) : (
              <p className="save-bar-more">
                {keptAt ? `Your browser closed before you saved, so we kept ${count === 1 ? "it" : "them"}. Students see the old version.` : "Students see the old version until you save."}
              </p>
            )}
          </div>
          <div className="save-bar-buttons">
            {problem?.key && (
              <button type="button" className="btn btn-plain save-bar-more" disabled={saving || canceling} aria-busy={canceling} onClick={() => void cancelOne(problem.key!)} data-testid="cancel-one">
                Cancel just that one
              </button>
            )}
            <button type="button" className="btn btn-plain save-bar-more" disabled={saving || canceling} onClick={() => setDialog("changes")} data-testid="see-changes">
              See changes
            </button>
            <button type="button" className="btn btn-plain save-bar-more" disabled={saving || canceling} onClick={() => setDialog("cancel")} data-testid="cancel-changes">
              Cancel {words}
            </button>
            {saveButton}
          </div>
        </Bar>
      ) : (
        done && (
          <Bar tone="done" testId="saved-bar">
            <Tick />
            <div className="save-bar-words">
              <strong>Saved</strong>
              <p>{done.text}</p>
              {done.note && <p>{done.note}</p>}
            </div>
            {done.note && (
              <button type="button" className="btn btn-plain" onClick={() => setDone(null)}>
                Got it
              </button>
            )}
          </Bar>
        )
      )}
      {dialog === "changes" && dirty && (
        <PopUp title={words.replace(" ", " unsaved ")} testId="changes-dialog" onClose={close} strip={<>{keepEditing()}{saveButton}</>}>
          <p>Here&rsquo;s what students will see once you save. Nothing else on the {noun} changes.</p>
          <ul className="change-list" data-testid="change-list">
            {edits.flatMap((e) =>
              e.lines.map((line, i) => (
                <li key={`${e.key}:${i}`}>
                  <strong>{line.label}</strong>
                  {line.was !== undefined ? (
                    <>
                      <span>
                        Was: <s>{line.was}</s>
                      </span>
                      <span>Now: {line.now}</span>
                    </>
                  ) : (
                    <span>New: {line.now}</span>
                  )}
                </li>
              )),
            )}
          </ul>
        </PopUp>
      )}
      {dialog === "leave" && dirty && (
        <PopUp
          title={`Save your ${words}?`}
          size="form"
          testId="leave-dialog"
          onClose={close}
          strip={
            <>
              {keepEditing()}
              <button type="button" className="btn btn-plain" disabled={saving} onClick={() => setDialog("cancel")} data-testid="leave-cancel">
                Cancel {words}
              </button>
              {saveButton}
            </>
          }
        >
          <p>Students see the old version until you save.</p>
        </PopUp>
      )}
      {dialog === "cancel" && dirty && (
        <PopUp
          title={`Cancel ${words}?`}
          size="question"
          role="alertdialog"
          testId="cancel-dialog"
          onClose={close}
          strip={
            <>
              {keepEditing()}
              <button type="button" className="btn btn-danger" disabled={canceling} aria-busy={canceling} onClick={() => void cancelAll()} data-testid="cancel-yes">
                {canceling ? "Canceling…" : `Cancel ${words}`}
              </button>
            </>
          }
        >
          <p>The {noun} goes back to what students see now.</p>
          {stuck && (
            <p className="save-bar-problem" role="alert" data-testid="cancel-problem">
              {stuck}
            </p>
          )}
        </PopUp>
      )}
      {dialog === "newer" && dirty && (
        <PopUp
          title="This was also changed somewhere else"
          size="form"
          testId="newer-dialog"
          onClose={close}
          strip={
            <>
              {keepEditing("Not yet")}
              <button type="button" className="btn btn-main" disabled={saving} aria-busy={saving} onClick={() => void save(true)} data-testid="save-anyway">
                Save my {words}
              </button>
            </>
          }
        >
          <p>
            Another window saved a change to this {noun} after you opened it here. Save yours too? Where both changed the same thing, yours replaces it. Everything
            else stays.
          </p>
        </PopUp>
      )}
    </OpenWorkContext.Provider>
  );
}

/** " from yesterday", in the teacher's own time. */
function KeptSince({ at }: { at: string }) {
  const ready = useInBrowser();
  return ready ? <> from {sinceWhen(at, new Date())}</> : null;
}

/**
 * Asks before leaving with changes waiting: a link, the browser's Back button,
 * or closing the page. `samePage`: also for a link to another view of this page (?set=…).
 */
export function useLeaving(dirty: boolean, ask: () => Promise<boolean>, samePage = false) {
  const router = useRouter();
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const click = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const to = new URL(link.href);
      if ((link.target && link.target !== "_self") || link.hasAttribute("download") || to.origin !== location.origin || (to.pathname === location.pathname && (!samePage || to.search === location.search))) return;
      e.preventDefault();
      e.stopPropagation();
      void ask().then((go) => go && router.push(to.pathname + to.search + to.hash));
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", click, true);
    };
  }, [dirty, ask, router, samePage]);

  // Back: the page is in the history twice while changes wait, so the first
  // Back stays here and asks. With nothing waiting, that extra step is skipped.
  useEffect(() => {
    const state = () => (window.history.state ?? {}) as Record<string, unknown>;
    if (dirty && state().saveChanges !== "ask") {
      window.history.replaceState({ ...state(), saveChanges: "page" }, "");
      window.history.pushState({ ...state(), saveChanges: "ask" }, "", window.location.href);
    }
    const back = () => {
      if (state().saveChanges !== "page") return;
      if (!dirty) return window.history.back();
      window.history.forward();
      void ask().then((go) => go && window.history.go(-2));
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [dirty, ask]);
}

const TYPING = "textarea, [contenteditable='true'], input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=range], [type=file])";

/** Along the bottom of the page, over nothing: the page ends with as much room as it takes. */
function Bar({ tone, testId, children }: { tone: "wait" | "done"; testId: string; children: React.ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  // On a phone, while the keyboard is up: one short line above it.
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const look = () => setTyping(document.activeElement?.matches(TYPING) ?? false);
    look();
    // Moving from one box to the next isn't stopping.
    const later = () => setTimeout(look, 0);
    document.addEventListener("focusin", look);
    document.addEventListener("focusout", later);
    return () => {
      document.removeEventListener("focusin", look);
      document.removeEventListener("focusout", later);
    };
  }, []);
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const root = document.documentElement;
    const measure = () => {
      setHeight(el.offsetHeight);
      root.style.setProperty("--save-bar", `${el.offsetHeight}px`);
      // A phone's keyboard covers the bottom of the page without making it shorter.
      const view = window.visualViewport;
      const covered = view && view.scale === 1 ? Math.max(0, window.innerHeight - view.height - view.offsetTop) : 0;
      el.style.bottom = `${covered}px`;
    };
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    measure();
    window.visualViewport?.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("scroll", measure);
    return () => {
      watch.disconnect();
      window.visualViewport?.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("scroll", measure);
      root.style.removeProperty("--save-bar");
    };
  }, []);
  return (
    <>
      <div aria-hidden="true" className="print:hidden" style={{ height }} />
      <div ref={bar} className="save-bar" data-tone={tone} data-typing={typing || undefined} data-testid={testId} role="region" aria-label={tone === "wait" ? "Unsaved changes" : "Saved"}>
        {children}
        <span role="status" className="sr-only">
          {tone === "wait" ? "Unsaved changes. Students see the old version until you save." : "Saved."}
        </span>
      </div>
    </>
  );
}

const icon = { width: 24, height: 24, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
const Waiting = () => (
  <svg {...icon} className="save-bar-icon">
    <path d="M1.5 8s2.3-4.2 6.5-4.2S14.5 8 14.5 8s-2.3 4.2-6.5 4.2S1.5 8 1.5 8zM2.5 13.5l11-11" />
  </svg>
);
const Tick = () => (
  <svg {...icon} className="save-bar-icon">
    <circle cx="8" cy="8" r="6.3" />
    <path d="M5.2 8.2l2 2 3.7-4.2" />
  </svg>
);
