"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { OneTimeTip } from "@/app/ui/one-time-tip";
import { SavedCheck, SaveStatusPill, SaveStatusProvider, useAutosave } from "@/app/ui/save-status";
import { ToastProvider } from "@/app/ui/toast";
import { saveAssessmentSettings } from "@/lib/assessment-actions";
import { statusTag, tabLabel, tabOrder, type AssessmentTab, type HeaderPrimary, type PeriodSettings, type TabStatus } from "@/lib/assessment-page";
import { classPath, testLivePath } from "@/lib/paths";

// The assessment page's frame (docs/one-page-builder-design.md §3): a sticky
// header (breadcrumb, the name typed in place, the save pill, Draft or
// "Assigned · N periods", Preview as student, the primary slot: Assign… for
// a draft, the most urgent thing once assigned, §6), then the three tabs
// with a status line each and Next / Back at the end of each. Once assigned
// the tabs start with Periods & results. The panels are
// rendered by the server page and passed in; all stay mounted (hidden) so
// nothing typed is lost when switching. The open tab is in the URL (?tab=).

const TabContext = createContext<(tab: AssessmentTab) => void>(() => {});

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
const StatusContext = createContext<(tab: AssessmentTab, status: TabStatus) => void>(() => {});
export function useSetTabStatus() {
  return useContext(StatusContext);
}

export function useGoToTab() {
  return useContext(TabContext);
}

export function GoToTab({ tab, children, className }: { tab: AssessmentTab; children: React.ReactNode; className?: string }) {
  const go = useGoToTab();
  return (
    <button type="button" onClick={() => go(tab)} className={className ?? "font-medium text-brand-700 underline hover:text-brand-800"}>
      {children}
    </button>
  );
}

export function AssessmentShell({
  courseId,
  testId,
  breadcrumb,
  title,
  assigned,
  archived,
  locked,
  previewHref,
  initialTab,
  isNew,
  showTip,
  statuses,
  panels,
  more,
  primary,
}: {
  courseId: string;
  testId: string;
  breadcrumb: React.ReactNode;
  title: string;
  /** Periods it's assigned to (archived ones included). */
  assigned: number;
  archived: boolean;
  /** A student has started: the questions and how the paper is built are fixed. */
  locked: boolean;
  previewHref: string | null;
  initialTab: AssessmentTab;
  isNew: boolean;
  showTip: boolean;
  statuses: Record<AssessmentTab, TabStatus>;
  panels: Record<AssessmentTab, React.ReactNode>;
  /** Archive / Remove from class, or the More menu. */
  more: React.ReactNode;
  /** Once assigned: the header's primary slot (null: nothing urgent). A draft always shows Assign…. */
  primary?: HeaderPrimary;
}) {
  const tabs = tabOrder(assigned > 0);
  const id = useId();
  const [tab, setTab] = useState<AssessmentTab>(initialTab);
  // Server statuses, with what a tab reported since (cleared when the server's change).
  const [reported, setReported] = useState<{ from: Record<AssessmentTab, TabStatus>; tabs: Partial<Record<AssessmentTab, TabStatus>> }>({ from: statuses, tabs: {} });
  const live = reported.from === statuses ? { ...statuses, ...reported.tabs } : statuses;
  const report = (t: AssessmentTab, status: TabStatus) =>
    setReported((r) => ({ from: statuses, tabs: { ...(r.from === statuses ? r.tabs : {}), [t]: status } }));
  // Likewise the Settings tab's values, until the server's change.
  const [liveState, setLiveState] = useState<{ from: Record<AssessmentTab, TabStatus>; value: LiveSettings | null }>({ from: statuses, value: null });
  const liveValue = { live: liveState.from === statuses ? liveState.value : null, setLive: (next: LiveSettings) => setLiveState({ from: statuses, value: next }) };
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const top = useRef<HTMLDivElement>(null);

  const go = (next: AssessmentTab, focus = false) => {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    url.searchParams.delete("new");
    window.history.replaceState(window.history.state, "", url);
    if (focus) tabRefs.current[tabs.indexOf(next)]?.focus();
    else top.current?.scrollIntoView({ block: "start", behavior: "smooth" });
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

  const audience = assigned > 0 ? "Changes reach students right away" : "Only you can see this draft";
  const index = tabs.indexOf(tab);
  const slot: HeaderPrimary = assigned > 0 ? (primary ?? null) : { kind: "assign" };

  return (
    <ToastProvider>
      <SaveStatusProvider>
        <TabContext.Provider value={go}>
        <StatusContext.Provider value={report}>
        <LiveContext.Provider value={liveValue}>
          <div ref={top} className="scroll-mt-4" />
          <header className="sticky top-0 z-30 -mx-4 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10" data-testid="assessment-header">
            {breadcrumb}
            <div className="mt-2 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
                <NameField courseId={courseId} testId={testId} initial={title} autoSelect={isNew} disabled={archived} />
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    archived ? "bg-slate-100 text-slate-700" : assigned > 0 ? "bg-brand-50 text-brand-800" : "bg-slate-100 text-slate-700"
                  }`}
                  data-testid="assessment-status"
                >
                  {archived ? "Archived" : statusTag(assigned)}
                </span>
                <SaveStatusPill audience={audience} />
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {previewHref ? (
                  <Link href={previewHref} className={secondaryButtonClass}>
                    Preview as student
                  </Link>
                ) : (
                  <span className="text-xs text-slate-500">Add a question to preview it</span>
                )}
                {!archived && slot?.kind === "assign" && (
                  <button type="button" className={primaryButtonClass} onClick={() => go("periods")} data-testid="header-assign">
                    Assign…
                  </button>
                )}
                {!archived && slot?.kind === "live" && (
                  <Link
                    href={testLivePath(courseId, testId, slot.periodId)}
                    className="inline-flex items-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800"
                    data-testid="header-live"
                  >
                    <span aria-hidden className="h-2 w-2 rounded-full bg-white" />
                    {slot.label}
                  </Link>
                )}
                {!archived && slot?.kind === "attention" && (
                  <Link href={`${classPath(courseId)}#needs-attention`} className={primaryButtonClass} data-testid="header-attention">
                    {slot.label}
                  </Link>
                )}
                {more}
              </div>
            </div>
          </header>

          <div className="mt-4">
            <OneTimeTip tipKey="autosave_tip" show={showTip}>
              There&rsquo;s no Save button: STEMwise saves every change as you make it. Students see nothing until you Assign.
            </OneTimeTip>
          </div>
          {locked && !(assigned > 0 && tab === "periods") && (
            <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-700" data-testid="locked-note">
              Locked: students have started. The questions, time limit and shuffles can&rsquo;t change; dates and score
              release still can.
            </p>
          )}

          <div
            role="tablist"
            aria-label="Assessment"
            className="mt-6 grid grid-cols-3 gap-2 border-b border-slate-200"
            onKeyDown={(e) => {
              if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
              e.preventDefault();
              const n = tabs.length;
              const next = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (index + (e.key === "ArrowRight" ? 1 : -1) + n) % n;
              go(tabs[next], true);
            }}
          >
            {tabs.map((t, i) => {
              const s = live[t];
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
                  className={`-mb-px min-w-0 border-b-2 px-1 pb-2 text-left ${
                    tab === t ? "border-brand-600" : "border-transparent hover:border-slate-300"
                  }`}
                >
                  <span className={`block text-sm font-semibold ${tab === t ? "text-brand-800" : "text-slate-700"}`}>
                    {assigned === 0 && <span className="mr-1 text-slate-400">{i + 1}.</span>}
                    {tabLabel(t, assigned > 0)}
                  </span>
                  <span
                    className={`mt-0.5 block truncate text-xs ${
                      s.tone === "done" ? "text-emerald-700" : s.tone === "warn" ? "text-amber-700" : "text-orange-700"
                    }`}
                    data-testid={`tab-${t}-status`}
                  >
                    <span aria-hidden>{s.tone === "done" ? "✓ " : s.tone === "warn" ? "! " : ""}</span>
                    {s.text}
                  </span>
                </button>
              );
            })}
          </div>

          {tabs.map((t, i) => (
            <section
              key={t}
              role="tabpanel"
              id={`${id}-${t}-panel`}
              aria-labelledby={`${id}-${t}-tab`}
              hidden={tab !== t}
              tabIndex={0}
              className="mt-6 focus:outline-none"
              data-testid={`panel-${t}`}
            >
              {panels[t]}
              <div className="mt-8 flex items-center justify-between border-t border-slate-200 pt-4">
                {i > 0 ? (
                  <button type="button" className={secondaryButtonClass} onClick={() => go(tabs[i - 1])}>
                    ← {tabLabel(tabs[i - 1], assigned > 0)}
                  </button>
                ) : (
                  <span />
                )}
                {i < tabs.length - 1 && (
                  <button type="button" className={secondaryButtonClass} onClick={() => go(tabs[i + 1])} data-testid={`next-${t}`}>
                    Next: {tabLabel(tabs[i + 1], assigned > 0)} →
                  </button>
                )}
              </div>
            </section>
          ))}
        </LiveContext.Provider>
        </StatusContext.Provider>
        </TabContext.Provider>
      </SaveStatusProvider>
    </ToastProvider>
  );
}

/** The name, typed in place; saves after a pause (never empty). */
function NameField({
  courseId,
  testId,
  initial,
  autoSelect,
  disabled,
}: {
  courseId: string;
  testId: string;
  initial: string;
  autoSelect: boolean;
  disabled: boolean;
}) {
  const id = useId();
  const [value, setValue] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  const save = useAutosave((title: string) => saveAssessmentSettings(courseId, testId, { title }));
  useEffect(() => {
    if (!autoSelect) return;
    input.current?.focus();
    input.current?.select();
  }, [autoSelect]);
  const empty = value.trim() === "";
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:flex-none">
      <h1 className="sr-only">{value.trim() || "Untitled assessment"}</h1>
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
        data-testid="assessment-name"
        className="min-w-0 max-w-full rounded-lg border border-transparent bg-transparent px-2 py-1 text-2xl font-semibold tracking-tight text-slate-900 hover:border-slate-300 focus:border-brand-500 focus:outline-2 focus:outline-brand-500/30 disabled:hover:border-transparent"
      />
      {empty ? (
        <span className="text-xs font-medium text-red-700">Not saved: give it a name.</span>
      ) : (
        <SavedCheck state={save.state} error={save.error} />
      )}
    </div>
  );
}
