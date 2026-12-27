"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { askConfirm } from "@/app/ui/confirm";
import { useOpenWork, type Hold } from "@/app/ui/open-work";

// Saving without a Save button (docs/ux-principles.md §5,
// docs/one-page-builder-design.md §3.3):
//   - useAutosave: one field's save, after a short pause in typing, retried
//     when it fails, never losing what was typed;
//   - <SaveStatusProvider> + <SaveStatusPill>: the page header's status,
//     made from every field on the page ("✓ Saved automatically", "Saving…",
//     "Not saved, retrying…"); the only part screen readers hear;
//   - on work students can open, a field passes `hold`: its change waits for
//     Save changes instead (app/ui/save-changes.tsx);
//   - <SavedCheck>: the small "✓ Saved" next to a field for about 1.5
//     seconds, or its error until the save works.

/**
 * error: retrying on its own (the connection); failed: needs the teacher (a
 * check the value didn't pass); waiting: new dates or weights that need their
 * own click (app/ui/confirm-dates.tsx).
 */
export type SaveState = "idle" | "saving" | "saved" | "error" | "failed" | "waiting";
/** `retry: false` for an error trying again won't fix ("Two categories have the same name"). */
export type SaveResult = { error?: string; retry?: boolean } | void;

type Registry = {
  report: (id: string, state: SaveState) => void;
  remove: (id: string) => void;
  /** What letting go of a waiting change takes, if the teacher leaves without it. */
  letGo: (id: string, run: (() => void) | null) => void;
};

const SaveContext = createContext<{ registry: Registry; overall: SaveState } | null>(null);

/** Wrap a page whose fields save themselves; the pill shows them all. */
export function SaveStatusProvider({ children }: { children: React.ReactNode }) {
  const [states, setStates] = useState<Record<string, SaveState>>({});
  const lettingGo = useRef(new Map<string, () => void>());
  const registry = useMemo<Registry>(
    () => ({
      letGo: (id, run) => void (run ? lettingGo.current.set(id, run) : lettingGo.current.delete(id)),
      report: (id, state) => setStates((prev) => (prev[id] === state ? prev : { ...prev, [id]: state })),
      remove: (id) =>
        setStates((prev) => {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        }),
    }),
    [],
  );
  const values = Object.values(states);
  const overall: SaveState = values.includes("failed")
    ? "failed"
    : values.includes("error")
      ? "error"
      : values.includes("saving")
        ? "saving"
        : values.includes("waiting")
          ? "waiting"
          : values.includes("saved")
            ? "saved"
            : "idle";
  const value = useMemo(() => ({ registry, overall }), [registry, overall]);
  // Leaving while a change hasn't saved, or waits for a click: the browser asks first.
  const unsaved = values.some((v) => v === "saving" || v === "error" || v === "waiting");
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  // The browser asks only when the whole page goes; a link inside the app asks here.
  const waiting = values.includes("waiting");
  const router = useRouter();
  useEffect(() => {
    if (!waiting) return;
    const ask = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const to = new URL(link.href);
      if ((link.target && link.target !== "_self") || link.hasAttribute("download") || to.origin !== location.origin || to.pathname === location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      void askConfirm({ message: "Leave without saving? What you changed here goes back to how it was.", action: "Leave", stay: "Keep editing" }).then((leave) => {
        if (!leave) return;
        for (const run of lettingGo.current.values()) run();
        router.push(to.pathname + to.search + to.hash);
      });
    };
    document.addEventListener("click", ask, true);
    return () => document.removeEventListener("click", ask, true);
  }, [waiting, router]);
  return <SaveContext.Provider value={value}>{children}</SaveContext.Provider>;
}

/** Tells the page's pill how a save that isn't an autosave is going. `letGo`: for a waiting change kept outside the page. */
export function useReportSaving(state: SaveState, letGo?: () => void) {
  const id = useId();
  const ctx = useContext(SaveContext);
  const report = ctx?.registry.report;
  useEffect(() => {
    report?.(id, state);
  }, [report, id, state]);
  const remove = ctx?.registry.remove;
  useEffect(() => () => remove?.(id), [remove, id]);
  const register = ctx?.registry.letGo;
  useEffect(() => {
    if (!letGo) return;
    register?.(id, letGo);
    return () => register?.(id, null);
  }, [register, id, letGo]);
}

/** Two saves that share one "✓ Saved": whichever needs saying most. */
export function bothSaves(a: { state: SaveState; error: string | null }, b: { state: SaveState; error: string | null }) {
  for (const s of ["failed", "error", "saving", "saved"] as const) {
    if (a.state === s) return a;
    if (b.state === s) return b;
  }
  return a;
}

/** Closing the tab asks first until `done`: for a save whose own page is already left. */
function warnUntil(done: () => boolean) {
  const warn = (e: BeforeUnloadEvent) => (done() ? window.removeEventListener("beforeunload", warn) : e.preventDefault());
  window.addEventListener("beforeunload", warn);
}

const RETRY_MS = [2_000, 5_000, 10_000, 20_000];

/**
 * One field's saving. `save(value)` returns { error } when it fails; a
 * failure is retried with the latest value (2, 5, 10, then every 20 seconds)
 * until it works, and the field keeps what was typed throughout.
 * `schedule(value)` saves after `delay` ms with no further change (typing);
 * `saveNow(value)` saves at once (switches, menus, leaving a text box).
 * `hold`: on work students can open, both hold the value for Save changes.
 */
export function useAutosave<T>(save: (value: T) => Promise<SaveResult>, { delay = 800, hold }: { delay?: number; hold?: Hold<T> } = {}) {
  const [state, setState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const saveRef = useRef(save);
  const latest = useRef<{ value: T } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef(false);
  const again = useRef(false);
  const attempt = useRef(0);
  const run = useRef<() => Promise<void>>(async () => {});

  const holdRef = useRef(hold);

  useEffect(() => {
    saveRef.current = save;
    holdRef.current = hold;
  }, [save, hold]);

  useReportSaving(state);

  useEffect(() => {
    run.current = async () => {
      if (running.current) {
        again.current = true;
        return;
      }
      const pending = latest.current;
      timer.current = null;
      if (!pending) return;
      running.current = true;
      setState("saving");
      let failed: string | null = null;
      let retry = true;
      try {
        const result = await saveRef.current(pending.value);
        if (result && result.error) {
          failed = result.error;
          retry = result.retry !== false;
        }
      } catch {
        failed = "Couldn't reach STEMwise. Check your connection.";
      }
      running.current = false;
      if (failed && !retry) {
        // Waits for the teacher to change the value (schedule or saveNow).
        setState("failed");
        setError(failed);
        if (again.current && latest.current !== pending) {
          again.current = false;
          void run.current();
        }
        return;
      }
      if (failed) {
        setState("error");
        setError(failed);
        const wait = RETRY_MS[Math.min(attempt.current, RETRY_MS.length - 1)];
        attempt.current += 1;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void run.current(), wait);
        return;
      }
      attempt.current = 0;
      setError(null);
      if (latest.current !== pending) {
        // A newer value came in while saving: save it now if it asked to
        // be, otherwise its own timer will (still "Saving…" until then).
        if (again.current) {
          again.current = false;
          void run.current();
        }
        return;
      }
      again.current = false;
      latest.current = null;
      setState("saved");
      holdRef.current?.saved(pending.value);
    };
  });

  // Leaving the page before the pause is over, or between two tries: save it
  // now. It keeps trying from the next page, and until it's through, closing
  // the tab asks first.
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
        void run.current();
      }
      if (running.current) warnUntil(() => latest.current === null || !(running.current || timer.current));
    },
    [],
  );

  const schedule = useCallback(
    (value: T) => {
      if (holdRef.current?.put(value)) return;
      latest.current = { value };
      attempt.current = 0;
      // Not saved yet: the page says "Saving…" until it is, so leaving now isn't "saved".
      setState("saving");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void run.current(), delay);
    },
    [delay],
  );
  const saveNow = useCallback((value?: T) => {
    if (value !== undefined && holdRef.current?.put(value)) return;
    if (value !== undefined) latest.current = { value };
    attempt.current = 0;
    if (timer.current) clearTimeout(timer.current);
    void run.current();
  }, []);

  return { state, error, schedule, saveNow };
}

/** If a page's controls wait for it to wake up, this shows after 8 seconds: its scripts may never have arrived. */
export function WaitingTooLong({ ready, className = "" }: { ready: boolean; className?: string }) {
  if (ready) return null;
  return (
    <div className="waiting-too-long">
      <p className={`rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 ${className}`}>
        This page is taking a while to get ready. If nothing changes, reload it.
      </p>
    </div>
  );
}

/** The header pill. `audience` says who sees the change; `ready` is false while the page can't save yet. */
export function SaveStatusPill({ audience, ready = true }: { audience?: string; ready?: boolean }) {
  const ctx = useContext(SaveContext);
  const overall = ctx?.overall ?? "idle";
  // Open work doesn't save by itself: its bar says what's waiting. Dates and anything else that does save still show here.
  // Not even "Getting ready…", which would move the page as it goes.
  if (useOpenWork()?.holding && (!ready || overall === "idle" || overall === "saved")) return null;
  const text = !ready
    ? "Getting ready…"
    : overall === "saving"
      ? "Saving…"
      : overall === "error"
        ? "Not saved, retrying…"
        : overall === "failed"
          ? "Not saved: see the message below"
          : overall === "waiting"
            ? "New changes not saved yet"
            : "✓ Saved automatically";
  const tone =
    overall === "failed"
      ? "border-red-200 bg-red-50 text-red-800"
      : overall === "error" || overall === "waiting"
        ? "border-amber-300 bg-amber-50 text-amber-900"
        : overall === "saving" || !ready
        ? "border-slate-300 bg-white text-slate-700"
        : "border-emerald-200 bg-emerald-50 text-emerald-800";
  return (
    <p
      role="status"
      aria-live="polite"
      data-testid="save-status"
      data-state={overall}
      className={`inline-flex flex-wrap items-center gap-x-1.5 rounded-full border-[1.5px] px-3 py-1 text-xs font-semibold ${tone}`}
    >
      {/* As wide as its usual text in every state, so the header doesn't move when it changes. */}
      <span className="after:invisible after:block after:h-0 after:overflow-hidden after:content-['✓_Saved_automatically']">{text}</span>
      {audience && overall !== "error" && overall !== "failed" && overall !== "waiting" && <span className="font-normal">· {audience}</span>}
    </p>
  );
}

/** "✓ Saved" next to a field for about 1.5 seconds after it saves; its error stays until the save works. */
export function SavedCheck({ state, error, className = "" }: { state: SaveState; error?: string | null; className?: string }) {
  const [flash, setFlash] = useState(false);
  const previous = useRef<SaveState>(state);
  useEffect(() => {
    const was = previous.current;
    previous.current = state;
    if (state !== "saved" || was === "saved") return;
    const on = setTimeout(() => setFlash(true), 0);
    const off = setTimeout(() => setFlash(false), 1_500);
    return () => {
      clearTimeout(on);
      clearTimeout(off);
    };
  }, [state]);
  if (state === "error" || state === "failed") {
    return (
      <span className={`text-xs font-medium text-red-700 ${className}`} data-testid="field-error">
        Not saved: {error ?? "try again."}
        {state === "error" && " Retrying…"}
      </span>
    );
  }
  const visible = flash && state === "saved";
  return (
    <span
      aria-hidden="true"
      data-testid="saved-check"
      data-visible={visible ? "true" : "false"}
      className={`text-xs font-medium text-emerald-700 transition-opacity duration-500 ${visible ? "opacity-100" : "opacity-0"} ${className}`}
    >
      ✓ Saved
    </span>
  );
}
