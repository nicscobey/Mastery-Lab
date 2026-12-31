"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  addMonths,
  byDay,
  dayKey,
  dayLabel,
  fromDayKey,
  monthDays,
  moveDay,
  rangeTitle,
  sameDay,
  shownText,
  startOfDay,
  visibleRange,
  weekDays,
  NOT_CHECKED,
  type CalendarItem,
} from "@/lib/home-calendar";
import { SubmitWord } from "@/app/ui/submit-by";
import { SUBMIT_WORDS } from "@/lib/submit-by";
import { classColorHex } from "@/lib/student-home";
import { noSchoolDays } from "@/lib/student-home-actions";

// The calendar view of "My work" on student Home
// (docs/hand-in-grader-calendar-design.md, Part 3). It draws the List's own
// rows: nothing here reads "what's due" a second time. Choices (Month/Week,
// hidden classes) are kept on this device only.

export type CalendarClass = { id: string; name: string; color: string };
type Mode = "month" | "week";

const MODE_KEY = "stemwise.home.calendarMode";
const HIDDEN_KEY = "stemwise.home.hiddenClasses";

function readStored<T>(key: string, parse: (raw: string) => T | null, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : (parse(raw) ?? fallback);
  } catch {
    return fallback;
  }
}
function store(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private browsing: the choice just isn't remembered.
  }
}

const PHONE = "(max-width: 639px)";
function usePhone(): boolean {
  return useSyncExternalStore(
    (on) => {
      const m = window.matchMedia(PHONE);
      m.addEventListener("change", on);
      return () => m.removeEventListener("change", on);
    },
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const toneClass: Record<CalendarItem["status"]["tone"], string> = {
  done: "text-accent-700",
  missing: "text-red-700 font-semibold",
  late: "text-amber-800 font-semibold",
  due: "text-slate-500",
};

export function HomeCalendar({
  items,
  classes,
  now,
  onAddToCalendar,
}: {
  items: CalendarItem[];
  classes: CalendarClass[];
  now: Date;
  onAddToCalendar: () => void;
}) {
  const phone = usePhone();
  const today = startOfDay(now);
  // A phone opens in Week; a computer opens in the last choice (Month at first).
  const [mode, setModeState] = useState<Mode>(() =>
    window.matchMedia(PHONE).matches
      ? "week"
      : readStored<Mode>(MODE_KEY, (r) => (r === "week" || r === "month" ? r : null), "month"),
  );
  const [hidden, setHidden] = useState<Set<string>>(
    () => new Set(readStored<string[]>(HIDDEN_KEY, (r) => (Array.isArray(JSON.parse(r)) ? JSON.parse(r) : null), [])),
  );
  // The focused day (the grid's one Tab stop) and the day opened as a list.
  const [focus, setFocus] = useState<Date>(today);
  const [openDay, setOpenDay] = useState<Date | null>(null);
  const [offDays, setOffDays] = useState<Map<string, boolean>>(new Map());
  const cellRefs = useRef(new Map<string, HTMLDivElement>());
  const wantFocus = useRef(false);
  const dayList = useRef<HTMLDivElement>(null);
  const setCell = (key: string, el: HTMLDivElement | null) => {
    if (el) cellRefs.current.set(key, el);
    else cellRefs.current.delete(key);
  };

  const setMode = (m: Mode) => {
    setModeState(m);
    store(MODE_KEY, m);
  };
  const toggleClass = (id: string) =>
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      store(HIDDEN_KEY, JSON.stringify([...next]));
      return next;
    });

  const shown = useMemo(() => items.filter((i) => !hidden.has(i.courseId)), [items, hidden]);
  const days = byDay(shown);
  const visible = mode === "month" ? monthDays(focus) : weekDays(focus);
  const inView = (d: Date) => (mode === "month" ? d.getMonth() === focus.getMonth() : true);
  const countInView = visible.filter(inView).reduce((n, d) => n + (days.get(dayKey(d))?.length ?? 0), 0);

  // No-school days for what's on screen (read once per range; a failed read just shows no shading).
  const [from, to] = visibleRange(mode, focus);
  useEffect(() => {
    const first = fromDayKey(from);
    const last = fromDayKey(to);
    let missing = false;
    for (let d = first; d <= last; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      if (!offDays.has(dayKey(d))) missing = true;
    }
    if (!missing) return;
    let live = true;
    noSchoolDays(from, to).then((r) => {
      if (!live || !r.days) return;
      const off = new Set(r.days);
      setOffDays((m) => {
        const next = new Map(m);
        for (let d = first; d <= last; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
          next.set(dayKey(d), off.has(dayKey(d)));
        }
        return next;
      });
    });
    return () => {
      live = false;
    };
  }, [from, to, offDays]);

  useEffect(() => {
    if (!wantFocus.current) return;
    wantFocus.current = false;
    cellRefs.current.get(dayKey(focus))?.focus();
  }, [focus, mode]);

  const go = (n: number) => {
    setOpenDay(null);
    setFocus((f) => (mode === "month" ? addMonths(f, n) : new Date(f.getFullYear(), f.getMonth(), f.getDate() + 7 * n)));
  };
  const goToday = () => {
    setOpenDay(null);
    setFocus(today);
  };
  const open = (d: Date) => {
    setFocus(d);
    setOpenDay(d);
    requestAnimationFrame(() => dayList.current?.focus());
  };
  const onKey = (e: React.KeyboardEvent, d: Date) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open(d);
      return;
    }
    const next = moveDay(d, e.key);
    if (!next) return;
    e.preventDefault();
    wantFocus.current = true;
    setFocus(next);
  };

  const openItems = openDay ? (days.get(dayKey(openDay)) ?? []) : [];
  const shownCount = classes.filter((c) => !hidden.has(c.id)).length;

  return (
    <div className="px-5 py-4" data-testid="home-calendar" data-mode={mode}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => go(-1)}
            aria-label={mode === "month" ? "Previous month" : "Previous week"}
            className={navButton}
          >
            ‹
          </button>
          <h3
            className="min-w-40 text-center text-sm font-semibold text-slate-900"
            aria-live="polite"
            data-testid="calendar-title"
          >
            {rangeTitle(mode, focus)}
          </h3>
          <button
            type="button"
            onClick={() => go(1)}
            aria-label={mode === "month" ? "Next month" : "Next week"}
            className={navButton}
          >
            ›
          </button>
          <button type="button" onClick={goToday} className={`${navButton} px-3`} data-testid="calendar-today">
            Today
          </button>
        </div>
        <div className="flex items-center gap-2">
          <div role="group" aria-label="Calendar view" className="segments">
            {(["month", "week"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={segmentClass(mode === m)}
                data-testid={`calendar-${m}`}
              >
                {m === "month" ? "Month" : "Week"}
              </button>
            ))}
          </div>
          <button type="button" onClick={onAddToCalendar} className={`${navButton} px-3`} data-testid="calendar-add-to-phone">
            Add to my phone&rsquo;s calendar
          </button>
        </div>
      </div>

      {classes.length > 1 && (
        <ClassSwitches classes={classes} hidden={hidden} toggle={toggleClass} phone={phone} shownCount={shownCount} />
      )}

      {phone && mode === "week" ? (
        <PhoneWeek
          days={visible}
          items={days}
          offDays={offDays}
          today={today}
          focus={focus}
          refOf={setCell}
          onKey={onKey}
          open={open}
        />
      ) : (
        <div
          role="grid"
          aria-label={`${rangeTitle(mode, focus)}. Use the arrow keys to move between days; Enter lists a day.`}
          className="mt-3 overflow-hidden rounded-lg border border-slate-200"
          data-testid="calendar-grid"
        >
          <div role="row" className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
            {WEEKDAYS.map((w) => (
              <div key={w} role="columnheader" className="px-2 py-1.5 text-xs font-semibold text-slate-600">
                {w}
              </div>
            ))}
          </div>
          {chunk(visible, 7).map((week) => (
            <div role="row" key={dayKey(week[0])} className="grid grid-cols-7 border-b border-slate-200 last:border-b-0">
              {week.map((d) => (
                <DayCell
                  key={dayKey(d)}
                  d={d}
                  items={days.get(dayKey(d)) ?? []}
                  inView={inView(d)}
                  noSchool={offDays.get(dayKey(d)) === true}
                  isToday={sameDay(d, today)}
                  isFocus={sameDay(d, focus)}
                  isOpen={openDay !== null && sameDay(d, openDay)}
                  tall={mode === "week"}
                  refOf={(el) => setCell(dayKey(d), el)}
                  onKey={onKey}
                  open={open}
                />
              ))}
            </div>
          ))}
        </div>
      )}

      {countInView === 0 && (
        <p className="mt-3 text-sm text-slate-500" data-testid="calendar-empty">
          {mode === "month" ? "Nothing due this month" : "Nothing due this week"}
          {hidden.size > 0 ? " in the classes shown." : "."}
        </p>
      )}

      {openDay && (
        <div
          ref={dayList}
          tabIndex={-1}
          className="mt-4 rounded-lg border border-slate-200 outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          data-testid="calendar-day-list"
          aria-label={dayLabel(openDay, openItems.length)}
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-2">
            <h4 className="text-sm font-semibold text-slate-900">
              {openDay.toLocaleDateString("en-US", {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
              {offDays.get(dayKey(openDay)) ? <span className="ml-2 font-normal text-slate-500">No school</span> : null}
            </h4>
            <button
              type="button"
              onClick={() => {
                const d = openDay;
                setOpenDay(null);
                wantFocus.current = true;
                setFocus(new Date(d));
              }}
              className="rounded-md px-2 py-1 text-sm font-medium text-slate-600 hover:bg-slate-100"
            >
              Close
            </button>
          </div>
          {openItems.length === 0 ? (
            <p className="px-4 py-3 text-sm text-slate-500">Nothing due this day.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {openItems.map((i) => (
                <li
                  key={i.key}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5"
                  data-testid="calendar-day-item"
                >
                  <span
                    aria-hidden="true"
                    className="inline-block size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: classColorHex(i.color) }}
                  />
                  <Link
                    href={i.href}
                    className={`min-w-0 flex-1 text-sm text-slate-900 hover:text-brand-700 ${i.bold ? "font-semibold" : "font-medium"}`}
                  >
                    {kindWord(i)}
                    {i.title}
                  </Link>
                  <span className="text-sm text-slate-500">{i.className}</span>
                  <SubmitWord by={i.submitBy} whole className="text-sm text-navy" />
                  <span className={`text-sm ${toneClass[i.status.tone]}`}>{statusText(i)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

const navButton =
  "btn btn-small btn-plain";
const segmentClass = (on: boolean) =>
  `segment ${on ? "bg-navy text-white" : ""}`;

const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** "Quiz: " or "Test: " before a quiz's or test's title. */
const kindWord = (i: CalendarItem) => (i.kind === "quiz" ? "Quiz: " : i.kind === "test" ? "Test: " : "");

/** "Due 10:00 PM", "Opens 9:55 AM", "Done", "Missing", "Late", "Open". */
function statusText(i: CalendarItem): string {
  if (i.status.tone !== "due" || i.status.word === "Open" || i.status.word === NOT_CHECKED) return i.status.word;
  return `${i.bold ? "Opens" : "Due"} ${i.status.word}`;
}

function DayCell({
  d,
  items,
  inView,
  noSchool,
  isToday,
  isFocus,
  isOpen,
  tall,
  refOf,
  onKey,
  open,
}: {
  d: Date;
  items: CalendarItem[];
  inView: boolean;
  noSchool: boolean;
  isToday: boolean;
  isFocus: boolean;
  isOpen: boolean;
  tall: boolean;
  refOf: (el: HTMLDivElement | null) => void;
  onKey: (e: React.KeyboardEvent, d: Date) => void;
  open: (d: Date) => void;
}) {
  const max = tall ? 8 : 3;
  return (
    <div
      ref={refOf}
      role="gridcell"
      tabIndex={isFocus ? 0 : -1}
      aria-label={dayLabel(d, items.length, noSchool)}
      aria-selected={isOpen}
      onKeyDown={(e) => onKey(e, d)}
      onClick={() => open(d)}
      className={`min-w-0 cursor-pointer border-r border-slate-200 p-1.5 text-left last:border-r-0 outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-inset ${
        tall ? "min-h-40" : "min-h-24"
      } ${noSchool ? "bg-slate-100" : inView ? "bg-white" : "bg-slate-50/60"} ${isOpen ? "ring-3 ring-navy ring-inset" : ""}`}
      data-testid="calendar-day"
      data-day={dayKey(d)}
      data-no-school={noSchool || undefined}
    >
      <div className="flex items-center justify-between gap-1">
        <span
          className={`inline-flex size-6 items-center justify-center rounded-full text-xs ${
            isToday ? "bg-navy font-semibold text-white" : inView ? "text-slate-900" : "text-slate-500"
          }`}
        >
          {d.getDate()}
        </span>
        {noSchool && <span className="truncate text-xs font-medium text-slate-500">No school</span>}
      </div>
      <ul className="mt-1 space-y-0.5">
        {items.slice(0, max).map((i) => (
          <li key={i.key} data-testid="calendar-item" data-kind={i.kind} data-status={i.status.word}>
            <Link
              href={i.href}
              tabIndex={-1}
              onClick={(e) => e.stopPropagation()}
              className={`block truncate rounded border-l-4 bg-gray px-1 py-0.5 text-xs leading-tight text-slate-900 hover:bg-brand-50 ${
                i.bold ? "font-bold" : ""
              }`}
              style={{ borderLeftColor: classColorHex(i.color) }}
              title={`${kindWord(i)}${i.title} · ${i.className} · ${SUBMIT_WORDS[i.submitBy]} · ${statusText(i)}`}
            >
              {kindWord(i)}
              {i.title}
              <SubmitWord by={i.submitBy} className="block truncate font-normal text-navy" />
              <span className={`block truncate font-normal ${toneClass[i.status.tone]}`}>{statusText(i)}</span>
            </Link>
          </li>
        ))}
        {items.length > max && <li className="px-1 text-xs font-medium text-slate-600">+{items.length - max} more</li>}
      </ul>
    </div>
  );
}

/** A phone: the week as a strip of 7 days, with each day's work listed below. */
function PhoneWeek({
  days,
  items,
  offDays,
  today,
  focus,
  refOf,
  onKey,
  open,
}: {
  days: Date[];
  items: Map<string, CalendarItem[]>;
  offDays: Map<string, boolean>;
  today: Date;
  focus: Date;
  refOf: (key: string, el: HTMLDivElement | null) => void;
  onKey: (e: React.KeyboardEvent, d: Date) => void;
  open: (d: Date) => void;
}) {
  return (
    <>
      <div
        role="grid"
        aria-label="Week. Use the arrow keys to move between days; Enter lists a day."
        className="mt-3"
        data-testid="calendar-grid"
      >
        <div role="row" className="grid grid-cols-7 gap-1">
          {days.map((d) => {
            const list = items.get(dayKey(d)) ?? [];
            const off = offDays.get(dayKey(d)) === true;
            return (
              <div
                key={dayKey(d)}
                ref={(el) => refOf(dayKey(d), el)}
                role="gridcell"
                tabIndex={sameDay(d, focus) ? 0 : -1}
                aria-label={dayLabel(d, list.length, off)}
                onKeyDown={(e) => onKey(e, d)}
                onClick={() => open(d)}
                className={`flex cursor-pointer flex-col items-center rounded-lg border py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                  off ? "border-slate-200 bg-slate-100" : "border-slate-200 bg-white"
                }`}
                data-testid="calendar-day"
                data-day={dayKey(d)}
                data-no-school={off || undefined}
              >
                <span className="text-slate-500">{WEEKDAYS[(d.getDay() + 6) % 7].slice(0, 2)}</span>
                <span
                  className={`mt-0.5 inline-flex size-6 items-center justify-center rounded-full ${sameDay(d, today) ? "bg-brand-600 font-semibold text-white" : "text-slate-800"}`}
                >
                  {d.getDate()}
                </span>
                <span className="mt-1 flex h-1.5 gap-0.5" aria-hidden="true">
                  {list.slice(0, 3).map((i) => (
                    <span key={i.key} className="size-1.5 rounded-full" style={{ backgroundColor: classColorHex(i.color) }} />
                  ))}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-3 space-y-3" data-testid="calendar-week-list">
        {days.some((d) => items.get(dayKey(d))?.length) && (
          <p className="-mb-2 pr-2 text-right text-xs font-semibold text-slate-600" aria-hidden="true">
            Submit
          </p>
        )}
        {days.map((d) => {
          const list = items.get(dayKey(d)) ?? [];
          const off = offDays.get(dayKey(d)) === true;
          if (list.length === 0 && !off) return null;
          return (
            <section key={dayKey(d)} aria-label={dayLabel(d, list.length, off)}>
              <h4 className="text-xs font-semibold text-slate-600">
                {d.toLocaleDateString("en-US", {
                  weekday: "long",
                  month: "short",
                  day: "numeric",
                })}
                {off ? " · No school" : ""}
              </h4>
              <ul className="mt-1 space-y-1">
                {list.map((i) => (
                  <li key={i.key} data-testid="calendar-item" data-kind={i.kind} data-status={i.status.word}>
                    <Link
                      href={i.href}
                      className={`flex items-center gap-2 rounded-md border-l-4 bg-slate-50 px-2 py-1.5 text-sm text-slate-900 ${i.bold ? "font-bold" : "font-medium"}`}
                      style={{ borderLeftColor: classColorHex(i.color) }}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">
                          {kindWord(i)}
                          {i.title}
                        </span>
                        <span className={`block text-xs font-normal ${toneClass[i.status.tone]}`}>{statusText(i)}</span>
                      </span>
                      <SubmitWord by={i.submitBy} className="max-w-24 shrink-0 text-right text-sm font-normal text-slate-900" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}

function ClassSwitches({
  classes,
  hidden,
  toggle,
  phone,
  shownCount,
}: {
  classes: CalendarClass[];
  hidden: Set<string>;
  toggle: (id: string) => void;
  phone: boolean;
  shownCount: number;
}) {
  const buttons = classes.map((c) => {
    const on = !hidden.has(c.id);
    return (
      <button
        key={c.id}
        type="button"
        aria-pressed={on}
        onClick={() => toggle(c.id)}
        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${
          on
            ? "border-slate-300 bg-white font-medium text-slate-900"
            : "border-dashed border-slate-300 bg-slate-50 text-slate-500 line-through"
        }`}
        data-testid="calendar-class"
      >
        <span
          aria-hidden="true"
          className="inline-block size-2.5 rounded-full"
          style={{ backgroundColor: on ? classColorHex(c.color) : "#cbd5e1" }}
        />
        {c.name}
      </button>
    );
  });
  const count = shownText(shownCount, classes.length);
  if (phone) {
    return (
      <details className="mt-3" data-testid="calendar-classes-menu">
        <summary className="cursor-pointer text-sm font-medium text-slate-700">Classes: {count}</summary>
        <div className="mt-2 flex flex-wrap gap-2">{buttons}</div>
      </details>
    );
  }
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="calendar-classes">
      <span className="text-sm font-medium text-slate-700">Show classes:</span>
      {buttons}
      <span className="text-sm text-slate-500" data-testid="calendar-classes-count">
        {count}
      </span>
    </div>
  );
}
