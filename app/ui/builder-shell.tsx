"use client";

import { SeeAsStudent } from "@/app/ui/see-as-student";
import { useClassClosed } from "@/app/ui/closed-class";
import Link from "next/link";
import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { settingSpec, useHold, useOpenWork } from "@/app/ui/open-work";
import { OneTimeTip } from "@/app/ui/one-time-tip";
import { SavedCheck, SaveStatusPill, SaveStatusProvider, useAutosave, WaitingTooLong, type SaveResult } from "@/app/ui/save-status";
import { StepFace } from "@/app/ui/step-tabs";
import { ToastProvider } from "@/app/ui/toast";
import type { PeriodSettings, TabStatus } from "@/lib/assessment-page";

// The frame of an item's page, shared by assessments and practice
// (docs/one-page-builder-design.md §3, §12): a sticky header (breadcrumb, the
// name typed in place, the save pill, Draft or "Assigned · N periods",
// Preview, the primary slot: Assign… for a draft, the most urgent thing once
// assigned, §6), then the tabs with a status line each and Next / Back at the
// end of each. The page passes the tabs in order (Periods first once
// assigned) with their labels. The panels are rendered by the server page and
// passed in; all stay mounted (hidden) so nothing typed is lost when
// switching. The open tab is in the URL (?tab=).

const TabContext = createContext<(tab: string) => void>(() => {});

/** Switch tabs from inside a panel ("Go to Questions"). */
/**
 * The Settings tab's values as they change, for Periods & dates (the time
 * limit for short classes, the settings each period copies). Null: the
 * page's own (field saves don't reload the page; a reload clears this).
 */
export type LiveSettings = { timeLimit: number; item: PeriodSettings };
const LiveContext = createContext<{ live: LiveSettings | null; setLive: (next: LiveSettings) => void }>({ live: null, setLive: () => {} });
export function useLiveSettings() {
  return useContext(LiveContext);
}

/** A tab's status line as the page changes (field saves don't reload the page). */
const StatusContext = createContext<(tab: string, status: TabStatus) => void>(() => {});
export function useSetTabStatus() {
  return useContext(StatusContext);
}

export function useGoToTab() {
  return useContext(TabContext);
}

export function GoToTab({ tab, children, className }: { tab: string; children: React.ReactNode; className?: string }) {
  const go = useGoToTab();
  return (
    <button type="button" onClick={() => go(tab)} className={className ?? "font-medium text-brand-700 underline hover:text-brand-800"}>
      {children}
    </button>
  );
}

export function BuilderShell({
  kind,
  breadcrumb,
  title,
  saveTitle,
  assigned,
  statusText,
  archived,
  note,
  notice,
  preview,
  tabs,
  labels,
  initialTab,
  isNew,
  showTip,
  statuses,
  panels,
  above,
  more,
  primary,
  assignOff,
}: {
  /** For the tab list's name and the test ids ("assessment-name", "practice-name"). */
  kind: "assessment" | "practice" | "video" | "handin";
  breadcrumb: React.ReactNode;
  title: string;
  /** Saves the name (after a pause in typing). */
  saveTitle: (title: string) => Promise<SaveResult>;
  /** Periods it's assigned to (archived ones included). */
  assigned: number;
  /** "Draft" or "Assigned · 4 periods". */
  statusText: string;
  archived: boolean;
  /** A note above the tabs (shown on every tab but Periods once assigned): "Locked: students have started…". */
  note?: React.ReactNode;
  /** Above every tab, whatever is open: only the Test student has started it. */
  notice?: React.ReactNode;
  /** Preview as student (null: `preview.missing` says why not). */
  preview: { href: string | null; label: string; missing: string };
  /** The tabs in order, and each one's label. */
  tabs: string[];
  labels: Record<string, string>;
  initialTab: string;
  isNew: boolean;
  showTip: boolean;
  statuses: Record<string, TabStatus>;
  panels: Record<string, React.ReactNode>;
  /** At the top of a tab, and still usable once the class is closed. */
  above?: Partial<Record<string, React.ReactNode>>;
  /** Archive / Remove from class, or the More menu. */
  more: React.ReactNode;
  /** Once assigned: the header's primary slot (null: nothing urgent). A draft always shows Assign…. */
  primary?: React.ReactNode;
  /** Why a draft's Assign… is off: something else on the page comes first. */
  assignOff?: string;
}) {
  const ready = useInBrowser();
  const closed = useClassClosed();
  const id = useId();
  // The open tab stays when the fields start over (Cancel changes).
  const work = useOpenWork();
  const [tab, setTab] = useState<string>(typeof work?.remembered.tab === "string" ? work.remembered.tab : initialTab);
  // Server statuses, with what a tab reported since (cleared when the server's change).
  const [reported, setReported] = useState<{ from: Record<string, TabStatus>; tabs: Partial<Record<string, TabStatus>> }>({ from: statuses, tabs: {} });
  const live = reported.from === statuses ? { ...statuses, ...reported.tabs } : statuses;
  const report = (t: string, status: TabStatus) =>
    setReported((r) => ({ from: statuses, tabs: { ...(r.from === statuses ? r.tabs : {}), [t]: status } }));
  // Likewise the Settings tab's values, until the server's change.
  const [liveState, setLiveState] = useState<{ from: Record<string, TabStatus>; value: LiveSettings | null }>({ from: statuses, value: null });
  const liveValue = { live: liveState.from === statuses ? liveState.value : null, setLive: (next: LiveSettings) => setLiveState({ from: statuses, value: next }) };
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const top = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLDivElement>(null);
  useClosedOff(strip, under);

  const go = (next: string, focus = false) => {
    setTab(next);
    work?.remember("tab", () => next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    url.searchParams.delete("new");
    window.history.replaceState(window.history.state, "", url);
    if (!focus) return top.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    tabRefs.current[tabs.indexOf(next)]?.focus({ preventScroll: true });
    // Chosen from the tabs partway down a page: the new tab starts at its own beginning.
    if (top.current && top.current.getBoundingClientRect().top < 0) top.current.scrollIntoView({ block: "start" });
  };

  // The address keeps the open tab and drops a new draft's ?new=1 (its name
  // was selected once; a reload shouldn't again). Done again after each
  // server refresh (`statuses` is new then): the router puts back the address
  // it navigated to.
  const tabOnce = useRef(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    const before = url.search;
    url.searchParams.delete("new");
    if (tabOnce.current || url.searchParams.has("tab")) url.searchParams.set("tab", tab);
    tabOnce.current = tabOnce.current || url.searchParams.has("tab");
    if (url.search !== before) window.history.replaceState(window.history.state, "", url);
  }, [tab, statuses]);

  const audience = assigned > 0 ? "Students can't open it yet" : "Students can’t see this draft";
  const index = tabs.indexOf(tab);

  return (
    <ToastProvider>
      <SaveStatusProvider>
        <TabContext.Provider value={go}>
        <StatusContext.Provider value={report}>
        <LiveContext.Provider value={liveValue}>
          <div ref={top} className="scroll-mt-4" />
          {/* Until the page can save, everything on it waits, and the pill says so: a click then would do nothing. Links still work. */}
          <fieldset disabled={!ready} aria-busy={!ready} data-testid="builder-controls" className={`min-w-0 ${ready ? "" : "cursor-progress"}`}>
            <legend className="sr-only">{{ assessment: "This assessment", practice: "This practice", video: "This video", handin: "This hand-in" }[kind]}</legend>
            {/* The name and the tabs stay in view together (app/look.css): the tabs never slide under the top. */}
            <div className="editor-top">
            <header className="page-top pt-3 pb-3" data-testid={`${kind}-header`}>
              <div className="editor-back">{breadcrumb}</div>
              <div className="mt-2 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
                  <NameField kind={kind} save={saveTitle} initial={title} autoSelect={isNew && ready} disabled={archived || closed} />
                  <span
                    className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                      archived ? "bg-slate-100 text-slate-700" : assigned > 0 ? "bg-brand-50 text-brand-800" : "bg-slate-100 text-slate-700"
                    }`}
                    data-testid={`${kind}-status`}
                  >
                    {closed ? "Closed" : archived ? "Archived" : statusText}
                  </span>
                  {!closed && <SaveStatusPill audience={audience} ready={ready} />}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {preview.href ? (
                    <Link href={preview.href} className={secondaryButtonClass}>
                      {preview.label}
                    </Link>
                  ) : (
                    <span className="text-xs text-slate-500">{preview.missing}</span>
                  )}
                  {!archived && !closed && <SeeAsStudent />}
                  {!archived && !closed && assigned === 0 && (
                    <button type="button" className={primaryButtonClass} onClick={() => go("periods")} disabled={Boolean(assignOff)} title={assignOff} data-testid="header-assign">
                      Assign…
                    </button>
                  )}
                  {!archived && !closed && assigned > 0 && primary}
                  {!closed && more}
                </div>
              </div>
            </header>

            <div
              ref={strip}
              role="tablist"
              aria-label={{ assessment: "Assessment", practice: "Practice", video: "Video", handin: "Hand-in" }[kind]}
              className="page-top step-tabs"
              data-steps={tabs.length}
              style={{ "--steps": tabs.length } as React.CSSProperties}
              onKeyDown={(e) => {
                if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
                e.preventDefault();
                const n = tabs.length;
                const next = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (index + (e.key === "ArrowRight" ? 1 : -1) + n) % n;
                go(tabs[next], true);
              }}
            >
              {tabs.map((t, i) => {
                const s = live[t] ?? { tone: "todo" as const, text: "" };
                return (
                  <button
                    key={t}
                    ref={(el) => {
                      tabRefs.current[i] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`${id}-${t}-tab`}
                    aria-controls={`${id}-${t}-panel`}
                    aria-selected={tab === t}
                    tabIndex={tab === t ? 0 : -1}
                    onClick={() => go(t, true)}
                    data-testid={`tab-${t}`}
                    data-tone={s.tone}
                    className="step-tab"
                  >
                    <StepFace number={i + 1} tone={s.tone} name={labels[t]} status={s.text} testId={`tab-${t}-status`} />
                  </button>
                );
              })}
            </div>

            </div>
            <div ref={under} />

            <WaitingTooLong ready={ready} className="mt-4" />
            <div className="mt-4">
              <OneTimeTip tipKey="autosave_tip" show={showTip && !closed}>
                STEMwise saves a draft as you work on it. Once students can open it, your changes wait until you press Save changes, and
                new dates wait for their own button.
              </OneTimeTip>
            </div>
            {notice}
            {!closed && note && !(assigned > 0 && tab === "periods") && note}

            {tabs.map((t, i) => (
              <section
                key={t}
                role="tabpanel"
                id={`${id}-${t}-panel`}
                aria-labelledby={`${id}-${t}-tab`}
                hidden={tab !== t}
                tabIndex={0}
                className={`mt-6 focus:outline-none ${ready ? "" : "opacity-60"}`}
                data-testid={`panel-${t}`}
              >
                {above?.[t]}
                {/* In a closed class only the results still work: there's nothing to change in them but the scores, which the database keeps. */}
                <fieldset disabled={closed && t !== "results"} className="min-w-0">
                  {panels[t]}
                </fieldset>
                <div className="mt-8 flex items-center justify-between border-t-[1.5px] border-slate-200 pt-4">
                  {i > 0 ? (
                    <button type="button" className={secondaryButtonClass} onClick={() => go(tabs[i - 1])}>
                      ← {labels[tabs[i - 1]]}
                    </button>
                  ) : (
                    <span />
                  )}
                  {i < tabs.length - 1 && (
                    <button type="button" className={secondaryButtonClass} onClick={() => go(tabs[i + 1])} data-testid={`next-${t}`}>
                      Next: {labels[tabs[i + 1]]} →
                    </button>
                  )}
                </div>
              </section>
            ))}
          </fieldset>
        </LiveContext.Provider>
        </StatusContext.Provider>
        </TabContext.Provider>
      </SaveStatusProvider>
    </ToastProvider>
  );
}

/**
 * Marks the tabs while the page is under them, for their look then (app/look.css). `under` is where the page starts:
 * it's right below the tabs until they stay behind. Straight on the element, so scrolling draws nothing again.
 */
function useClosedOff(tabs: React.RefObject<HTMLElement | null>, under: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const look = () => {
      if (!tabs.current || !under.current) return;
      const over = tabs.current.getBoundingClientRect().bottom - under.current.getBoundingClientRect().top > 1;
      tabs.current.toggleAttribute("data-over-page", over);
    };
    look();
    window.addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    return () => {
      window.removeEventListener("scroll", look);
      window.removeEventListener("resize", look);
    };
  }, [tabs, under]);
}

/** The name, typed in place; saves after a pause (never empty). */
function NameField({
  kind,
  save: saveValue,
  initial,
  autoSelect,
  disabled,
}: {
  kind: "assessment" | "practice" | "video" | "handin";
  save: (title: string) => Promise<SaveResult>;
  initial: string;
  autoSelect: boolean;
  disabled: boolean;
}) {
  const id = useId();
  const hold = useHold(settingSpec("title", "Name", initial, (v) => v));
  const [value, setValue] = useState(hold.start);
  const input = useRef<HTMLInputElement>(null);
  const save = useAutosave(saveValue, { hold });
  useEffect(() => {
    if (!autoSelect) return;
    input.current?.focus();
    input.current?.select();
  }, [autoSelect]);
  const empty = value.trim() === "";
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:flex-none">
      <h1 className="sr-only">{value.trim() || `Untitled ${kind === "handin" ? "hand-in" : kind}`}</h1>
      <label htmlFor={id} className="sr-only">
        Name
      </label>
      <input
        ref={input}
        id={id}
        value={value}
        disabled={disabled}
        maxLength={200}
        size={Math.min(Math.max(value.length, 12), 48)}
        onChange={(e) => {
          setValue(e.target.value);
          if (e.target.value.trim()) save.schedule(e.target.value);
        }}
        onBlur={() => !empty && save.saveNow()}
        aria-invalid={empty || undefined}
        data-testid={`${kind}-name`}
        className="title-input"
      />
      {empty ? (
        <span className="text-xs font-medium text-red-700">Not saved: give it a name.</span>
      ) : (
        <SavedCheck state={save.state} error={save.error} />
      )}
    </div>
  );
}
