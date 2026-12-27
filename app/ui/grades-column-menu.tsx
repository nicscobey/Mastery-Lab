"use client";

import { useClassRole } from "@/app/ui/class-role";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { createPortal } from "react-dom";
import { Caret } from "@/app/ui/caret";
import { LocalTime, useInBrowser } from "@/app/ui/local-time";
import { MenuLine, onDarkPage } from "@/app/ui/menu";
import { ChangeScores } from "@/app/ui/change-scores";
import { HideScores } from "@/app/ui/hide-scores";
import { MessageWho } from "@/app/ui/message-who";
import { useToast } from "@/app/ui/toast";
import { removeChanges, restoreChanges, type ScorePlace } from "@/lib/score-change-actions";
import { SORTS, sortQuery, type SortBy } from "@/lib/grade-filters";
import type { GradeView } from "@/lib/grade-view";
import { setItemGradeView } from "@/lib/grade-view-actions";
import { classGradesPath } from "@/lib/paths";
import type { Term } from "@/lib/semesters";

// The menu on an item's heading in Grades (docs/class-grade-design.md, "An
// item's menu"): its due date in each period, then what a teacher does with a
// whole column. It's drawn over the page, not in the table, whose own
// scrolling box would cut it off. On a phone it comes up from the bottom.

const VIEWS: { id: GradeView; label: string }[] = [
  { id: "percent", label: "Percent" },
  { id: "points", label: "Points" },
];
type Sub = "sort" | "view";
type Place = { top: number; left: number; compact: boolean; subLeft: boolean };

const WIDTH = 288;
const SUB_WIDTH = 224;

export function ColumnMenu({
  courseId,
  activityId,
  title,
  period,
  semester,
  dates,
  dateWord,
  sort,
  view,
  worth,
  scores,
  work,
  share,
}: {
  courseId: string;
  activityId: string;
  title: string;
  /** The one period shown, or null for all of them. */
  period: { id: string; label: string } | null;
  semester: Term | null;
  /** Each period shown, with its own date. */
  dates: { period: string; dueAt: string | null }[];
  dateWord: "Due" | "Closes";
  /** How this item sorts the students now, if it does. */
  sort: SortBy | null;
  /** Null: nothing to write as points. */
  view: GradeView | null;
  worth: number;
  /** How many are filled in, curved, and left out of the curve; null for work with no grade. */
  scores: { filled: number; curved: number; notCurved: number } | null;
  /** The page for grading it, or its results. */
  work: { label: string; href: string };
  /** Assessments and hand-ins: the rest show their scores right away. */
  share: { count: number; any: boolean; sharedIn: { id: string; label: string; count: number }[]; href: string; settingsHref: string } | null;
}) {
  const { canEdit } = useClassRole();
  const ready = useInBrowser();
  const router = useRouter();
  const query = useSearchParams();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [sub, setSub] = useState<Sub | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [messaging, setMessaging] = useState(false);
  const [hiding, setHiding] = useState(false);
  const [changing, setChanging] = useState<"fill" | "curve" | null>(null);
  const toast = useToast();
  const where: ScorePlace = { courseId, activityId, periodId: period?.id ?? null, semester };
  const open = place !== null;

  const close = (refocus = true) => {
    setPlace(null);
    setSub(null);
    setError(null);
    if (refocus) button.current?.focus({ preventScroll: true });
  };
  const show = () => {
    const r = button.current!.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.right - WIDTH, innerWidth - WIDTH - 8));
    setPlace({
      top: r.bottom + 4,
      left,
      // No room for a second box beside it: its choices take the menu's place.
      compact: innerWidth < 640 || innerHeight < 560,
      subLeft: left + WIDTH + SUB_WIDTH > innerWidth - 8,
    });
  };

  // The keyboard starts on the first row, and on the first choice of a list inside.
  useLayoutEffect(() => {
    if (!place) return;
    // Low on the screen: it moves up until all of it shows, and so does the list beside it.
    const el = menu.current;
    if (el && innerWidth >= 640) {
      const top = Math.max(8, Math.min(place.top, innerHeight - 8 - el.offsetHeight));
      el.style.top = `${top}px`;
      const beside = place.compact ? null : el.querySelector<HTMLElement>("[data-sub]");
      const row = el.querySelector<HTMLElement>(`[data-opens="${sub}"]`);
      if (beside && row) beside.style.top = `${Math.max(8 - top, Math.min(row.offsetTop - 8, innerHeight - 8 - beside.offsetHeight - top))}px`;
    }
    el?.querySelector<HTMLElement>(sub ? `[data-sub="${sub}"] [role^=menuitem]` : "[role^=menuitem]")?.focus({ preventScroll: true });
  }, [place, sub]);

  useEffect(() => {
    if (!open) return;
    const width = innerWidth;
    const from = button.current!.getBoundingClientRect();
    const away = () => {
      setPlace(null);
      setSub(null);
      setError(null);
    };
    const outside = (e: PointerEvent) => {
      const at = e.target as Node;
      if (!menu.current?.contains(at) && !button.current?.contains(at)) away();
    };
    // It's placed beside the button, so it goes when the button moves. (A phone's address bar changes only the height.)
    // Moved, not just scrolled: news of a scroll from just before it opened can still be on its way.
    const scrolled = () => {
      const now = button.current?.getBoundingClientRect();
      if (!now || Math.abs(now.top - from.top) + Math.abs(now.left - from.left) > 2) away();
    };
    const resized = () => {
      if (innerWidth !== width) away();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", resized);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", resized);
    };
  }, [open]);

  const sortBy = (by: SortBy | null) => {
    close();
    const next = new URLSearchParams(query);
    if (by) next.set("sort", sortQuery({ item: activityId, by }));
    else next.delete("sort");
    start(() => router.replace(`${classGradesPath(courseId)}${next.size > 0 ? `?${next}` : ""}`, { scroll: false }));
  };
  const setView = (next: GradeView) => {
    if (next === view) return close();
    start(async () => {
      const r = await setItemGradeView(courseId, activityId, next);
      if (r.error) setError(r.error);
      else close();
    });
  };

  const undoChange = (kind: "fill" | "curve") =>
    start(async () => {
      setError(null);
      const r = await removeChanges(where, kind).catch(() => ({ error: "Couldn't save. Check your connection and try again." }));
      if ("error" in r) return setError(r.error);
      close();
      toast({ message: kind === "fill" ? `Took back the filled-in scores on ${title}.` : `Took back the curve on ${title}.`, undo: () => restoreChanges(where, kind, r.before) });
    });

  const onKeyDown = (e: React.KeyboardEvent) => {
    const rows = [...(e.target as HTMLElement).closest("[data-rows]")!.querySelectorAll<HTMLElement>("[role^=menuitem]")].filter(
      (row) => row.closest("[data-rows]") === (e.target as HTMLElement).closest("[data-rows]"),
    );
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const back = () => {
      const from = sub;
      setSub(null);
      requestAnimationFrame(() => menu.current?.querySelector<HTMLElement>(`[data-opens="${from}"]`)?.focus());
    };
    const opens = (document.activeElement as HTMLElement).dataset.opens as Sub | undefined;
    if (e.key === "ArrowDown") rows[(at + 1) % rows.length]?.focus();
    else if (e.key === "ArrowUp") rows[(at - 1 + rows.length) % rows.length]?.focus();
    else if (e.key === "Home") rows[0]?.focus();
    else if (e.key === "End") rows.at(-1)?.focus();
    else if (e.key === "ArrowRight" && opens) setSub(opens);
    else if (e.key === "ArrowLeft" && sub) back();
    else if (e.key === "Escape") {
      if (sub) back();
      else close();
    } else if (e.key === "Tab") close();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const choices =
    sub === "sort" ? (
      <>
        <Choice label="Student name" on={sort === null} off={pending} pick={() => sortBy(null)} />
        <MenuLine />
        {SORTS.map((s) => (
          <Choice key={s.id} label={s.label} on={sort === s.id} off={pending} pick={() => sortBy(s.id)} />
        ))}
      </>
    ) : (
      VIEWS.map((v) => <Choice key={v.id} label={v.label} on={view === v.id} off={pending} pick={() => setView(v.id)} />)
    );
  const subLabel = sub === "sort" ? "Sort by" : "Show scores as";
  const alert = error && (
    <p role="alert" className="px-3 py-2 text-sm text-red-700">
      {error}
    </p>
  );

  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={!ready}
        aria-label={`Options for ${title}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-busy={pending}
        onClick={() => (open ? close() : show())}
        className={`grades-menu-button ${open ? "bg-navy text-white" : sort ? "bg-gray text-navy" : "bg-white text-navy hover:bg-gray"}`}
      >
        <Caret open={open} />
      </button>
      {place &&
        createPortal(
          <div
            ref={menu}
            id={id}
            role="menu"
            aria-label={`Options for ${title}`}
            data-rows=""
            onKeyDown={onKeyDown}
            onClick={(e) => {
              if (onDarkPage(e, e.currentTarget)) close();
            }}
            className="menu menu-sheet paper fixed z-60 text-left"
            style={{ top: place.top, left: place.left, width: WIDTH, ...(place.compact ? { maxHeight: "calc(100dvh - 16px)", overflowY: "auto" } : {}) }}
            data-testid="column-menu"
          >
            {sub && place.compact ? (
              <div role="group" aria-label={subLabel} data-sub={sub}>
                <button type="button" role="menuitem" onClick={() => setSub(null)} className="menu-item grades-menu-row font-semibold">
                  <Caret className="rotate-90" />
                  {subLabel}
                </button>
                <MenuLine />
                {choices}
                {alert}
              </div>
            ) : (
              <>
                <div className="px-3 pt-1.5 pb-2" data-testid="column-menu-dates">
                  <p className="font-bold text-navy [overflow-wrap:anywhere]">{title}</p>
                  <ul className="mt-1 max-h-40 overflow-y-auto text-sm">
                    {dates.map((d) => (
                      <li key={d.period} className="flex gap-3">
                        <span className="min-w-16 text-slate-600">{d.period}</span>
                        <span className="font-medium">
                          {d.dueAt ? (
                            <>
                              {dateWord} <LocalTime value={d.dueAt} weekday />
                            </>
                          ) : dateWord === "Due" ? (
                            "No due date"
                          ) : (
                            "No closing time"
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
                <MenuLine />
                <Opener which="sort" label="Sort by" now={SORTS.find((s) => s.id === sort)?.label ?? null} open={sub === "sort"} onOpen={setSub} />
                {view && canEdit && <Opener which="view" label="Show scores as" now={VIEWS.find((v) => v.id === view)!.label} open={sub === "view"} onOpen={setSub} />}
                <MenuLine />
                <Link role="menuitem" href={work.href} className="menu-item grades-menu-row">
                  {work.label}
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close(); // the heading's button has the focus again, so the pop-up gives it back there
                    setMessaging(true);
                  }}
                  className="menu-item grades-menu-row"
                >
                  Message students who…
                </button>
                {scores && canEdit && (
                  <>
                    <MenuLine />
                    <ScoreRowButton label="Fill in empty scores…" pick={() => (close(), setChanging("fill"))} />
                    {scores.filled > 0 && <ScoreRowButton label="Undo filled-in scores" note={String(scores.filled)} off={pending} pick={() => undoChange("fill")} />}
                    <ScoreRowButton
                      label="Curve scores…"
                      note={scores.notCurved > 0 ? `${scores.notCurved} ${scores.notCurved === 1 ? "isn’t" : "aren’t"} curved` : undefined}
                      pick={() => (close(), setChanging("curve"))}
                    />
                    {scores.curved > 0 && <ScoreRowButton label="Undo curve" note={String(scores.curved)} off={pending} pick={() => undoChange("curve")} />}
                    {!sub && alert}
                  </>
                )}
                {share && canEdit && (
                  <>
                    <MenuLine />
                    {share.count > 0 ? (
                      <Link role="menuitem" href={share.href} className="menu-item grades-menu-row">
                        <span className="flex-1">Share scores</span>
                        <span className="text-xs text-slate-600">{share.count} not shared</span>
                      </Link>
                    ) : (
                      <button type="button" role="menuitem" aria-disabled="true" className="menu-item grades-menu-row text-slate-600">
                        <span className="flex-1">Share scores</span>
                        <span className="text-xs">{share.any ? "All shared" : "No scores yet"}</span>
                      </button>
                    )}
                    {share.sharedIn.length > 0 && <ScoreRowButton label="Hide scores from students…" pick={() => (close(), setHiding(true))} />}
                    <Link role="menuitem" href={share.settingsHref} className="menu-item grades-menu-row">
                      When students see scores
                    </Link>
                  </>
                )}
                {sub && (
                  <div
                    role="menu"
                    aria-label={subLabel}
                    data-sub={sub}
                    data-rows=""
                    className="menu absolute"
                    style={{ width: SUB_WIDTH, ...(place.subLeft ? { right: "calc(100% - 4px)" } : { left: "calc(100% - 4px)" }) }}
                  >
                    {choices}
                    {alert}
                  </div>
                )}
              </>
            )}
          </div>,
          document.body,
        )}
      {hiding &&
        share &&
        createPortal(<HideScores courseId={courseId} activityId={activityId} title={title} periods={share.sharedIn} onClose={() => setHiding(false)} />, document.body)}
      {changing &&
        createPortal(
          <ChangeScores kind={changing} place={where} title={title} period={period?.label ?? null} show={{ as: view ?? "percent", worth }} onClose={() => setChanging(null)} />,
          document.body,
        )}
      {messaging &&
        createPortal(
          <MessageWho courseId={courseId} activityId={activityId} title={title} period={period} semester={semester} onClose={() => setMessaging(false)} />,
          document.body,
        )}
    </>
  );
}

/** A row that opens more choices, with the one that's on. */
function Opener({ which, label, now, open, onOpen }: { which: Sub; label: string; now: string | null; open: boolean; onOpen: (sub: Sub | null) => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      aria-haspopup="menu"
      aria-expanded={open}
      data-opens={which}
      onClick={() => onOpen(open ? null : which)}
      className={`menu-item grades-menu-row ${open ? "bg-gray" : ""}`}
    >
      <span className="flex-1">{label}</span>
      {now && <span className="text-xs text-slate-600">{now}</span>}
      <Caret className="-rotate-90" />
    </button>
  );
}

function ScoreRowButton({ label, note, off = false, pick }: { label: string; note?: string; off?: boolean; pick: () => void }) {
  return (
    <button type="button" role="menuitem" disabled={off} onClick={pick} className="menu-item grades-menu-row">
      <span className="flex-1">{label}</span>
      {note && <span className="text-xs text-slate-600">{note}</span>}
    </button>
  );
}

function Choice({ label, on, off, pick }: { label: string; on: boolean; off: boolean; pick: () => void }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={on} disabled={off} onClick={pick} className="menu-item grades-menu-row">
      <span aria-hidden="true" className="w-4 font-bold">
        {on ? "✓" : ""}
      </span>
      {label}
    </button>
  );
}
