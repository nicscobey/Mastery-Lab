"use client";

import { askConfirm } from "@/app/ui/confirm";
import { createContext, use, useState } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { useTransition } from "@/app/ui/use-transition";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import {
  bellTimeLabel,
  borrowsFrom,
  dateLabel,
  guessSchoolPeriod,
  isoWeekday,
  movesHeading,
  parseBellSchedule,
  reverseOrder,
  schoolTimeText,
  shortLabel,
  timesOn,
  WEEKDAY_NAMES,
  weekdaysLabel,
  yearMonths,
  type BellRow,
  type TimeSet,
} from "@/lib/school-calendar";
import {
  addDayType,
  applyMoves,
  clearMarks,
  connectGoogleCalendar,
  copyLastYear,
  deleteDayType,
  deleteTimeSet,
  fillYear,
  keepTimes,
  linkSchoolPeriod,
  linkSchoolPeriods,
  markDays,
  saveCalendarSettings,
  saveDayTypeTimes,
  startManualCalendar,
  switchToGoogle,
  switchToManual,
  syncNow,
  type CalendarActionResult,
} from "@/lib/school-calendar-actions";
import type { CalendarMove, DayType, SchoolCalendar, SchoolCalendarPage } from "@/lib/school-calendar-data";
import { classColorHex } from "@/lib/student-home";

// The School calendar page (docs/due-days-design.md §3). Server data comes
// in as props; every change is a server action that refreshes the page, and
// its result shows next to what was changed.

const ZONES = ["America/Los_Angeles", "America/Denver", "America/Phoenix", "America/Chicago", "America/New_York", "America/Anchorage", "Pacific/Honolulu"];

/** Whose calendar this is: a teacher's own, one that comes from their school, or the school's. */
type Whose = "own" | "follows" | "school";
const WhoseCalendar = createContext<Whose>("own");

function Message({ result, testId }: { result: CalendarActionResult | null | undefined; testId?: string }) {
  if (!result || (!result.error && !result.message)) return null;
  return (
    <p
      role={result.error ? "alert" : "status"}
      data-testid={testId}
      className={`mt-3 rounded-lg px-3 py-2 text-sm ${result.error ? "bg-red-50 text-red-700" : "bg-accent-50 text-accent-800"}`}
    >
      {result.error ?? result.message}
    </p>
  );
}

function Section({ title, description, children, testId }: { title: string; description?: string; children: React.ReactNode; testId?: string }) {
  return (
    <section className="mt-6 panel" data-testid={testId}>
      <header className="bar px-5 py-4">
        <h2 className="text-xl font-bold">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
      </header>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

function ZoneSelect({ name, value }: { name: string; value?: string }) {
  const zones = value && !ZONES.includes(value) ? [value, ...ZONES] : ZONES;
  return (
    <select name={name} defaultValue={value ?? "America/Los_Angeles"} className={inputClass}>
      {zones.map((z) => (
        <option key={z} value={z}>
          {z.replace("_", " ")}
        </option>
      ))}
    </select>
  );
}

// Setup -------------------------------------------------------------------------

export function SchoolCalendarSetup({ schoolYear, canCopyLastYear, forSchool = false }: { schoolYear: string; canCopyLastYear: boolean; /** Admin › Your school: one calendar for every teacher. */ forSchool?: boolean }) {
  const [google, connect, connecting] = useActionState(connectGoogleCalendar, {});
  const [manual, start, starting] = useActionState(startManualCalendar, {});
  const [byHand, setByHand] = useState(false);
  const [copied, setCopied] = useState<CalendarActionResult | null>(null);
  const [copying, startCopy] = useTransition();
  return (
    <div className="mt-6 space-y-6" data-testid="calendar-setup">
      <p className="max-w-2xl text-slate-600">
        Set up your school&apos;s calendar once. Then STEMwise knows which days are school days, what kind of day each one is,
        and when each {forSchool ? "period meets, in every class" : "of your periods meets"}.
      </p>
      {canCopyLastYear && (
        <Section title="Copy last year's times" description="The Calendar ID, school periods and bell times from last year. Days come from the new year's calendar.">
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={copying}
            onClick={() => startCopy(async () => setCopied(await copyLastYear(schoolYear, forSchool)))}
          >
            {copying ? "Copying…" : "Copy last year's times"}
          </button>
          <Message result={copied} />
        </Section>
      )}
      {!byHand ? (
        <Section title="1. Paste the Calendar ID or link" description="Your school's schedule as a shared Google Calendar or a calendar link from the school's website, with one event per school day (Day A, Day B, …).">
          <form action={connect} className="space-y-4">
            <input type="hidden" name="year" value={schoolYear} />
            {forSchool && <input type="hidden" name="forSchool" value="yes" />}
            <label className="block text-sm font-medium text-slate-700">
              Calendar ID or link
              <input
                name="calendar"
                required
                autoComplete="off"
                placeholder="c_abc123@group.calendar.google.com"
                className={inputClass}
                aria-describedby="calendar-id-help"
              />
            </label>
            <p id="calendar-id-help" className="text-sm text-slate-500">
              In Google Calendar, open the school calendar&apos;s <strong>Settings and sharing</strong>, then <strong>Integrate calendar</strong>, and
              copy the <strong>Calendar ID</strong>. The calendar&apos;s public address or embed link works too. Or paste the calendar link from your
              school&apos;s website: it starts with https:// or webcal://, often under <strong>Subscribe</strong> or <strong>Export</strong>.
            </p>
            <label className="block max-w-xs text-sm font-medium text-slate-700">
              Time zone
              <ZoneSelect name="timeZone" />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={primaryButtonClass} disabled={connecting}>
                {connecting ? "Reading the calendar…" : "Connect"}
              </button>
              <button type="button" className="text-sm font-medium text-brand-700 hover:text-brand-800" onClick={() => setByHand(true)}>
                My school doesn&apos;t have one
              </button>
            </div>
            <Message result={google} testId="setup-message" />
          </form>
        </Section>
      ) : (
        <Section title="Mark your days by hand" description="Make your kinds of day, then fill the year from your usual week and mark the days off.">
          <form action={start} className="grid gap-4 sm:grid-cols-3">
            <input type="hidden" name="year" value={schoolYear} />
            {forSchool && <input type="hidden" name="forSchool" value="yes" />}
            <label className="block text-sm font-medium text-slate-700">
              First day of school
              <input type="date" name="firstDay" required className={inputClass} />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Last day of school
              <input type="date" name="lastDay" required className={inputClass} />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Time zone
              <ZoneSelect name="timeZone" />
            </label>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
              <button type="submit" className={primaryButtonClass} disabled={starting}>
                {starting ? "Saving…" : "Start"}
              </button>
              <button type="button" className="text-sm font-medium text-brand-700 hover:text-brand-800" onClick={() => setByHand(false)}>
                Use a Google Calendar instead
              </button>
            </div>
            <div className="sm:col-span-3">
              <Message result={manual} />
            </div>
          </form>
        </Section>
      )}
    </div>
  );
}

// The page once set up ------------------------------------------------------------

export function SchoolCalendarView({ page, calendar, today, forSchool = false }: { page: SchoolCalendarPage; calendar: SchoolCalendar; today: string; forSchool?: boolean }) {
  const doubles = Object.entries(page.days).filter(([, d]) => d.otherTitles.length > 0);
  const whose: Whose = forSchool ? "school" : calendar.fromSchool ? "follows" : "own";
  const hasMarks = Object.values(page.days).some((d) => d.marked);
  if (whose === "follows") {
    return (
      <WhoseCalendar value="follows">
        <div className="mt-2" data-testid="school-calendar">
          <p className="rounded-lg border border-box bg-gray px-4 py-2.5 text-sm" role="status" data-testid="from-school">
            <strong>This comes from your school.</strong> {calendar.keeper ?? "An admin"} keeps the days and bell times up to date. You can still mark a day for your own classes, such as a field trip.
          </p>
          <Moves page={page} calendar={calendar} />
          <LinkPeriods page={page} />
          <YearView page={page} calendar={calendar} today={today} />
          <BellTimes page={page} />
          {hasMarks && <ClearMarks calendar={calendar} />}
        </div>
      </WhoseCalendar>
    );
  }
  return (
    <WhoseCalendar value={whose}>
      <div className="mt-2" data-testid="school-calendar">
        <SyncStatus calendar={calendar} />
        {!forSchool && <Moves page={page} calendar={calendar} />}
        {doubles.length > 0 && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="double-days">
            {doubles.map(([date, d]) => (
              <p key={date}>
                Two day events on {dateLabel(date)}: {[d.eventTitle, ...d.otherTitles].join(", ")}. Using {d.eventTitle}. Mark the day to settle it.
              </p>
            ))}
          </div>
        )}
        <DayTypes page={page} calendar={calendar} />
        {!forSchool && <LinkPeriods page={page} />}
        <YearView page={page} calendar={calendar} today={today} />
        {calendar.source === "manual" && <UsualWeek page={page} calendar={calendar} />}
        <Settings calendar={calendar} hasMarks={hasMarks} />
      </div>
    </WhoseCalendar>
  );
}

/** The school's bell times, to read. */
function BellTimes({ page }: { page: SchoolCalendarPage }) {
  const nameOf = new Map(page.schoolPeriods.map((p) => [p.id, p.name]));
  const shown = page.dayTypes.filter((d) => d.days > 0 && d.sets.length > 0);
  if (shown.length === 0) return null;
  return (
    <Section title="Bell times" testId="bell-times">
      <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.flatMap((d) =>
          d.sets.map((set) => (
            <div key={`${d.id}:${set.weekdays.join()}`}>
              <h3 className="text-sm font-semibold text-slate-900">{d.sets.length === 1 && set.weekdays.length === 0 ? d.title : `${d.title}, ${weekdaysLabel(set.weekdays)}`}</h3>
              <ul className="mt-1 space-y-0.5 text-sm text-slate-700">
                {[...set.times]
                  .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
                  .map((t) => (
                    <li key={t.schoolPeriodId}>
                      {nameOf.get(t.schoolPeriodId)}: {bellTimeLabel(t.startsAt)} to {bellTimeLabel(t.endsAt)}
                    </li>
                  ))}
              </ul>
            </div>
          )),
        )}
      </div>
    </Section>
  );
}

function ClearMarks({ calendar }: { calendar: SchoolCalendar }) {
  const [cleared, setCleared] = useState<CalendarActionResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="mt-4">
      <button
        type="button"
        className={secondaryButtonClass}
        disabled={pending}
        aria-busy={pending}
        onClick={async () => {
          if (await askConfirm({ message: "Clear every day you marked by hand and use the school calendar?", action: "Clear my marks", danger: true })) start(async () => setCleared(await clearMarks(calendar.id, null, null)));
        }}
      >
        Clear my marks and use the school calendar
      </button>
      <Message result={cleared} />
    </div>
  );
}

type SwitchForm = { state: CalendarActionResult; action: (formData: FormData) => void; pending: boolean };

function SyncStatus({ calendar }: { calendar: SchoolCalendar }) {
  const [result, setResult] = useState<CalendarActionResult | null>(null);
  const [pending, start] = useTransition();
  // Kept here: the switch forms go away once the source changes, their message stays.
  const [toManual, switchManual, switchingManual] = useActionState(switchToManual, {});
  const [toGoogle, switchGoogle, switchingGoogle] = useActionState(switchToGoogle, {});
  const switched = calendar.source === "manual" ? toManual : toGoogle;
  if (calendar.source === "manual") {
    return (
      <div data-testid="sync-status">
        <p className="text-sm text-slate-600">Marked by hand · {calendar.timeZone.replace("_", " ")}</p>
        {switched.ok && <Message result={switched} testId="switched-message" />}
        <UseGoogleInstead calendar={calendar} form={{ state: toGoogle, action: switchGoogle, pending: switchingGoogle }} />
      </div>
    );
  }
  return (
    <div data-testid="sync-status">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-slate-600">
        <span>
          {calendar.syncedAt ? `Synced ${schoolTimeText(calendar.syncedAt, calendar.timeZone)}` : "Not synced yet"} ·{" "}
          <span className="font-mono text-xs break-all">{calendar.googleCalendarId}</span>
        </span>
        <button
          type="button"
          className={secondaryButtonClass}
          disabled={pending} aria-busy={pending}
          onClick={() => start(async () => setResult(await syncNow(calendar.id)))}
        >
          {pending ? "Syncing…" : "Sync now"}
        </button>
      </div>
      {calendar.syncError && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" data-testid="sync-error">
          {calendar.syncError} {calendar.syncedAt ? "The last days that synced are still used." : "No days have synced yet."}
        </p>
      )}
      <Message result={result} testId="sync-message" />
      {switched.ok && <Message result={switched} testId="switched-message" />}
      <MarkByHandInstead
        calendar={calendar}
        prominent={Boolean(calendar.syncError)}
        form={{ state: toManual, action: switchManual, pending: switchingManual }}
      />
    </div>
  );
}

/** A Google calendar or calendar link → marked by hand (often one that can't sync: not public). */
function MarkByHandInstead({ calendar, prominent, form }: { calendar: SchoolCalendar; prominent: boolean; form: SwitchForm }) {
  const [open, setOpen] = useState(false);
  const { state, action, pending } = form;
  const needsDays = !calendar.firstDay || !calendar.lastDay;
  if (!open) {
    return (
      <button
        type="button"
        className={prominent ? `${secondaryButtonClass} mt-3` : "mt-2 text-sm font-medium text-brand-700 hover:text-brand-800"}
        onClick={() => setOpen(true)}
      >
        Mark days by hand instead
      </button>
    );
  }
  return (
    <form action={action} className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm" data-testid="switch-to-manual">
      <input type="hidden" name="calendarId" value={calendar.id} />
      <p className="text-slate-700">
        Your kinds of day, bell times and linked periods stay. The days from the school calendar are no longer used: you fill the year from your
        usual week and mark days off. You can switch back later.
      </p>
      {needsDays && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block font-medium text-slate-700">
            First day of school
            <input type="date" name="firstDay" required className={inputClass} />
          </label>
          <label className="block font-medium text-slate-700">
            Last day of school
            <input type="date" name="lastDay" required className={inputClass} />
          </label>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="submit" className={primaryButtonClass} disabled={pending} aria-busy={pending}>
          {pending ? "Switching…" : "Mark days by hand"}
        </button>
        <button type="button" className={secondaryButtonClass} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {state.error && <Message result={state} testId="switch-message" />}
    </form>
  );
}

/** A by-hand calendar → a Google calendar or calendar link; switches only once its feed reads. */
function UseGoogleInstead({ calendar, form }: { calendar: SchoolCalendar; form: SwitchForm }) {
  const [open, setOpen] = useState(false);
  const { state, action, pending } = form;
  if (!open) {
    return (
      <button type="button" className="mt-2 text-sm font-medium text-brand-700 hover:text-brand-800" onClick={() => setOpen(true)}>
        Use a Google Calendar instead
      </button>
    );
  }
  return (
    <form action={action} className="mt-3 max-w-2xl rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm" data-testid="switch-to-google">
      <input type="hidden" name="calendarId" value={calendar.id} />
      <label className="block font-medium text-slate-700">
        Calendar ID or link
        <input name="calendar" required autoComplete="off" placeholder="c_abc123@group.calendar.google.com" className={inputClass} />
      </label>
      <p className="mt-2 text-slate-600">
        The calendar has to be public. Your kinds of day, bell times and linked periods stay. Days you marked by hand (your usual week too) stay
        and still win over the school calendar until you clear them.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="submit" className={primaryButtonClass} disabled={pending} aria-busy={pending}>
          {pending ? "Reading the calendar…" : "Connect"}
        </button>
        <button type="button" className={secondaryButtonClass} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {state.error && <Message result={state} testId="switch-message" />}
    </form>
  );
}

// "This moves N due times" -----------------------------------------------------------

function moveLine(m: CalendarMove, zone: string, dayTypes: DayType[]): string {
  const isTest = m.kind === "quiz" || m.kind === "test";
  const day = m.newOpensAt ?? m.newDueAt;
  const t = (iso: string | null, withDate = false) => (iso ? schoolTimeText(iso, zone, withDate) : "—");
  const when = isTest ? `${t(m.oldOpensAt, true)}–${t(m.oldDueAt)} → ${t(m.newOpensAt, true)}–${t(m.newDueAt)}` : `${t(m.oldDueAt, true)} → ${t(m.newDueAt, true)}`;
  const parts = [`${m.title}${m.period ? ` · ${m.period}` : ""} · ${when}`];
  if (m.dayTitle && day) {
    const type = dayTypes.find((d) => d.title === m.dayTitle);
    const from = type ? timesOn(type, isoWeekday(day.slice(0, 10)), dayTypes).from : null;
    parts.push(`(${m.dayTitle}${m.provisional ? `, using ${from && from.id !== type?.id ? from.title : "borrowed"} times` : ""})`);
  }
  return parts.join(" ");
}

function shortWarning(m: CalendarMove): string | null {
  if (!(m.kind === "quiz" || m.kind === "test") || !m.timeLimitMinutes || !m.newOpensAt || !m.newDueAt) return null;
  const minutes = Math.round((Date.parse(m.newDueAt) - Date.parse(m.newOpensAt)) / 60_000);
  return minutes < m.timeLimitMinutes ? `shorter than the ${m.timeLimitMinutes}-minute time limit` : null;
}

const STAY_REASON: Record<string, string> = {
  past: "already past due",
  started: "it has opened or students have started",
  graded_earlier: "graded practice can't move earlier",
  no_meeting: "the period doesn't meet again this year",
};

function Moves({ page, calendar }: { page: SchoolCalendarPage; calendar: SchoolCalendar }) {
  const movable = page.moves.filter((m) => m.state === "move" || m.state === "earlier");
  const stays = page.moves.filter((m) => m.state !== "move" && m.state !== "earlier");
  const key = (m: CalendarMove) => `${m.kind}:${m.itemId}`;
  // Ticks belong to this list of moves: a new list (after a sync or a save) starts from its defaults.
  const signature = movable.map((m) => `${key(m)}:${m.newDueAt}`).join("|");
  const [ticks, setTicks] = useState<{ signature: string; set: Set<string> } | null>(null);
  const ticked = ticks?.signature === signature ? ticks.set : new Set(movable.filter((m) => m.state === "move").map(key));
  const setTicked = (f: (s: Set<string>) => Set<string>) => setTicks({ signature, set: f(ticked) });
  const [result, setResult] = useState<CalendarActionResult | null>(null);
  const [pending, start] = useTransition();
  if (movable.length === 0) return <Message result={result} testId="moves-message" />;
  const chosen = movable.filter((m) => ticked.has(key(m)));
  return (
    <section className="mt-6 rounded-xl border border-amber-300 bg-amber-50/60 px-5 py-4" data-testid="moves" aria-labelledby="moves-heading">
      <h2 id="moves-heading" className="text-base font-semibold text-slate-900">
        {movesHeading(movable.length)}
      </h2>
      <p className="mt-0.5 text-sm text-slate-600">
        {page.pendingSince
          ? `The school calendar changed (${schoolTimeText(page.pendingSince, calendar.timeZone)}). Nothing moves until you decide.`
          : "Nothing moves until you decide."}
      </p>
      <ul className="mt-3 space-y-2">
        {movable.map((m) => {
          const warn = shortWarning(m);
          return (
            <li key={key(m)} data-testid="move-row">
              <label className="flex items-start gap-3 text-sm text-slate-800">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4"
                  checked={ticked.has(key(m))}
                  onChange={(e) =>
                    setTicked((s) => {
                      const next = new Set(s);
                      if (e.target.checked) next.add(key(m));
                      else next.delete(key(m));
                      return next;
                    })
                  }
                />
                <span>
                  {moveLine(m, calendar.timeZone, page.dayTypes)}
                  {m.state === "earlier" && <span className="ml-1 font-medium text-amber-800">· earlier</span>}
                  {warn && <span className="ml-1 font-medium text-red-700">⚠ {warn}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {stays.length > 0 && (
        <p className="mt-3 text-sm text-slate-600">
          <span className="font-medium text-slate-900">
            {stays.length} {stays.length === 1 ? "stays" : "stay"} as {stays.length === 1 ? "it is" : "they are"}:
          </span>{" "}
          {stays.map((m) => `${m.title}${m.period ? ` (${m.period})` : ""}: ${STAY_REASON[m.state]}`).join(" · ")}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" className={secondaryButtonClass} disabled={pending} aria-busy={pending} onClick={() => start(async () => setResult(await keepTimes(calendar.id)))}>
          Keep the old times
        </button>
        <button
          type="button"
          className={primaryButtonClass}
          disabled={pending || chosen.length === 0} aria-busy={pending}
          onClick={() => start(async () => setResult(await applyMoves(calendar.id, chosen.map((m) => ({ kind: m.kind, id: m.itemId })))))}
        >
          {pending ? "Saving…" : `Move ${chosen.length}`}
        </button>
      </div>
      <Message result={result} testId="moves-message" />
    </section>
  );
}

// Kinds of day and their times ---------------------------------------------------------

function Dot({ type }: { type: Pick<DayType, "color" | "title"> }) {
  if (type.color) return <span aria-hidden="true" className="inline-block size-2.5 shrink-0 rounded-full" style={{ backgroundColor: classColorHex(type.color) }} />;
  return (
    <span aria-hidden="true" className="inline-flex size-5 shrink-0 items-center justify-center rounded bg-slate-100 text-xs font-semibold text-slate-700">
      {shortLabel(type.title)}
    </span>
  );
}

function DayTypes({ page, calendar }: { page: SchoolCalendarPage; calendar: SchoolCalendar }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [result, setResult] = useState<CalendarActionResult | null>(null);
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const used = page.dayTypes.filter((d) => d.inUse || d.days > 0 || calendar.source === "manual");
  const hidden = page.dayTypes.filter((d) => !used.includes(d));
  const isNew = (d: DayType) => !d.timesSet && d.days > 0;
  const ordered = [...used.filter(isNew), ...used.filter((d) => !isNew(d))];
  const row = (d: DayType) => {
    const from = borrowsFrom(d, page.dayTypes);
    return (
      <li key={d.id} className="py-3" data-testid="day-type">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Dot type={d} />
          <span className="font-medium text-slate-900">{d.title}</span>
          <span className="text-sm text-slate-500">
            · {d.days} {d.days === 1 ? "day" : "days"}
          </span>
          {isNew(d) ? (
            <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
              New kind of day: set its times{from ? ` (using ${from.title} times until then)` : ""}
            </span>
          ) : !d.timesSet ? (
            <span className="text-sm text-slate-500">{from ? `Using ${from.title} times` : "Times not set"}</span>
          ) : d.sets.some((x) => x.weekdays.length > 0) ? (
            <span className="text-sm text-slate-500" data-testid="time-sets-summary">
              {d.sets.map((x) => weekdaysLabel(x.weekdays)).join(" · ")}
            </span>
          ) : null}
          <span className="ml-auto flex gap-2">
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() => setEditing(editing === d.id ? null : d.id)}
              aria-expanded={editing === d.id}
            >
              {d.timesSet ? "Edit times" : "Set times"}
            </button>
            {d.days === 0 && (
              <button
                type="button"
                className="rounded-md px-2 py-1 text-sm font-medium text-red-700 hover:bg-red-50"
                disabled={pending} aria-busy={pending}
                onClick={async () => {
                  if (await askConfirm({ message: `Delete “${d.title}” and its times?`, action: "Delete" })) start(async () => setResult(await deleteDayType(d.id)));
                }}
              >
                Delete
              </button>
            )}
          </span>
        </div>
        {editing === d.id && <TimesEditor key={d.id} dayType={d} page={page} onDone={(r) => { setResult(r); if (!r.error) setEditing(null); }} />}
      </li>
    );
  };
  return (
    <Section
      title="Kinds of day"
      description="Each kind of day has its own bell times, the same every weekday or different on some. A period missing from a day doesn't meet that day."
      testId="day-types"
    >
      {ordered.length === 0 ? (
        <p className="text-sm text-slate-500">No kinds of day yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100">{ordered.map(row)}</ul>
      )}
      {hidden.length > 0 && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer font-medium text-slate-600">Not used any more ({hidden.length})</summary>
          <ul className="divide-y divide-slate-100">{hidden.map(row)}</ul>
        </details>
      )}
      {calendar.source === "manual" ? (
        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await addDayType(calendar.id, name);
              setResult(r);
              if (!r.error) setName("");
            });
          }}
        >
          <label className="block text-sm font-medium text-slate-700">
            Add a kind of day
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Day A, Minimum Day, …" className={inputClass} />
          </label>
          <button type="submit" className={secondaryButtonClass} disabled={pending || !name.trim()} aria-busy={pending}>
            Add
          </button>
        </form>
      ) : (
        calendar.ignoredEvents.length > 0 && (
          <details className="mt-4 text-sm" data-testid="ignored-events">
            <summary className="cursor-pointer font-medium text-slate-600">
              {calendar.ignoredEvents.length} other {calendar.ignoredEvents.length === 1 ? "event" : "events"} ignored (
              {calendar.ignoredEvents.slice(0, 3).map((e) => e.title).join(", ")}
              {calendar.ignoredEvents.length > 3 ? ", …" : ""})
            </summary>
            <ul className="mt-2 space-y-1">
              {calendar.ignoredEvents.map((e) => (
                <li key={e.title} className="flex flex-wrap items-center gap-3">
                  <span className="text-slate-700">
                    {e.title} · {e.days} {e.days === 1 ? "day" : "days"}
                  </span>
                  <button
                    type="button"
                    className="text-sm font-medium text-brand-700 hover:text-brand-800"
                    disabled={pending} aria-busy={pending}
                    onClick={() => start(async () => setResult(await addDayType(calendar.id, e.title)))}
                  >
                    Use as a kind of day
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )
      )}
      <Message result={result} testId="day-types-message" />
    </Section>
  );
}

type EditRow = BellRow & { key: number };

/** Every set of every kind of day, for "Copy from…": "Day A" alone, or "Day A · Mon & Fri". */
function copySources(page: SchoolCalendarPage) {
  return page.dayTypes.flatMap((d) =>
    d.sets.map((set, i) => ({
      key: `${d.id}:${i}`,
      dayType: d,
      set,
      label: d.sets.length === 1 && set.weekdays.length === 0 ? d.title : `${d.title} · ${weekdaysLabel(set.weekdays)}`,
    })),
  );
}

/**
 * A kind of day's bell times: "Every weekday", then a set for each group of
 * weekdays with different times ("+ Different times on…"). Each set saves on
 * its own; saving closes the editor.
 */
function TimesEditor({ dayType, page, onDone }: { dayType: DayType; page: SchoolCalendarPage; onDone: (r: CalendarActionResult) => void }) {
  const defaultSet = dayType.sets.find((x) => x.weekdays.length === 0) ?? null;
  const weekdaySets = dayType.sets.filter((x) => x.weekdays.length > 0);
  const from = borrowsFrom(dayType, page.dayTypes);
  const [adding, setAdding] = useState(false);
  const takenBy = (set: TimeSet | null) => dayType.sets.filter((x) => x !== set && x.weekdays.length > 0).flatMap((x) => x.weekdays);
  // A kind of day with only weekday sets shows "Every weekday" only when asked.
  const [showDefault, setShowDefault] = useState(defaultSet !== null || weekdaySets.length === 0);
  return (
    <div className="mt-3 space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-2 sm:p-4" data-testid="times-editor">
      {showDefault && (
        <SetEditor
          dayType={dayType}
          page={page}
          set={defaultSet}
          start={defaultSet?.times ?? (from ? (from.sets.find((x) => x.weekdays.length === 0)?.times ?? from.sets[0]?.times ?? []) : [])}
          startCopiedFrom={!defaultSet && from ? from.id : null}
          taken={[]}
          onDone={onDone}
        />
      )}
      {weekdaySets.map((set) => (
        <SetEditor key={set.weekdays.join(",")} dayType={dayType} page={page} set={set} start={set.times} startCopiedFrom={null} taken={takenBy(set)} onDone={onDone} />
      ))}
      {adding ? (
        <SetEditor dayType={dayType} page={page} set={null} weekdaySet start={[]} startCopiedFrom={null} taken={takenBy(null)} onDone={onDone} onCancel={() => setAdding(false)} />
      ) : (
        <div className="flex flex-wrap gap-4">
          <button type="button" className="text-sm font-medium text-brand-700 hover:text-brand-800" onClick={() => setAdding(true)}>
            + Different times on…
          </button>
          {!showDefault && (
            <button type="button" className="text-sm font-medium text-brand-700 hover:text-brand-800" onClick={() => setShowDefault(true)}>
              + Times for every other weekday
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function SetEditor({
  dayType,
  page,
  set,
  weekdaySet = false,
  start,
  startCopiedFrom,
  taken,
  onDone,
  onCancel,
}: {
  dayType: DayType;
  page: SchoolCalendarPage;
  /** The saved set this edits; null for a new one. */
  set: TimeSet | null;
  /** A new set for some weekdays (not "Every weekday"). */
  weekdaySet?: boolean;
  start: TimeSet["times"];
  startCopiedFrom: string | null;
  /** Weekdays other sets of this kind of day already have. */
  taken: number[];
  onDone: (r: CalendarActionResult) => void;
  onCancel?: () => void;
}) {
  const nameOf = (id: string) => page.schoolPeriods.find((p) => p.id === id)?.name ?? "";
  const fromTimes = (times: TimeSet["times"]): EditRow[] =>
    times
      .map((t, i) => ({ key: i, period: nameOf(t.schoolPeriodId), startsAt: t.startsAt, endsAt: t.endsAt }))
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const isWeekdays = weekdaySet || (set !== null && set.weekdays.length > 0);
  const [weekdays, setWeekdays] = useState<number[]>(set?.weekdays ?? []);
  const [rows, setRows] = useState<EditRow[]>(() => {
    const r = fromTimes(start);
    return r.length ? r : [{ key: 0, period: "Period 1", startsAt: "", endsAt: "" }];
  });
  const [copiedFrom, setCopiedFrom] = useState<string | null>(startCopiedFrom);
  const [paste, setPaste] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [result, setResult] = useState<CalendarActionResult | null>(null);
  const [pending, startSave] = useTransition();
  let nextKey = rows.reduce((m, r) => Math.max(m, r.key), 0) + 1;
  const update = (key: number, patch: Partial<BellRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const sources = copySources(page).filter((x) => !(x.dayType.id === dayType.id && x.set === set));
  const title = isWeekdays ? (weekdays.length ? weekdaysLabel(weekdays) : "Different times on…") : "Every weekday";
  const save = () =>
    startSave(async () => {
      const r = await saveDayTypeTimes(
        dayType.id,
        rows.filter((x) => x.period.trim()).map(({ period, startsAt, endsAt }) => ({ period, startsAt, endsAt })),
        copiedFrom,
        isWeekdays ? weekdays : [],
        set && set.weekdays.join(",") !== weekdays.join(",") ? set.weekdays : null,
      );
      setResult(r);
      onDone(r);
    });
  return (
    <fieldset className="min-w-0 rounded-md border border-slate-200 bg-white p-2 sm:p-3" data-testid="time-set" data-weekdays={isWeekdays ? weekdays.join(",") : ""}>
      <legend className="px-1 text-sm font-semibold text-slate-800">{title}</legend>
      {isWeekdays && (
        <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700" role="group" aria-label="Weekdays">
          {WEEKDAY_NAMES.slice(0, 5).map((name, i) => {
            const day = i + 1;
            const other = taken.includes(day);
            return (
              <label key={day} className={`flex items-center gap-1.5 ${other ? "text-slate-400" : ""}`}>
                <input
                  type="checkbox"
                  className="size-4"
                  checked={weekdays.includes(day)}
                  disabled={other}
                  onChange={(e) => setWeekdays((w) => (e.target.checked ? [...w, day].sort((a, b) => a - b) : w.filter((x) => x !== day)))}
                />
                {name}
                {other && <span className="sr-only"> (has its own times)</span>}
              </label>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        {sources.length > 0 && (
          <label className="block text-sm font-medium text-slate-700">
            Copy from…
            <select
              className={inputClass}
              value=""
              onChange={(e) => {
                const src = sources.find((x) => x.key === e.target.value);
                if (!src) return;
                setRows(fromTimes(src.set.times).map((r) => ({ ...r, key: nextKey++ })));
                setCopiedFrom(src.dayType.id);
                setNote(`Copied from ${src.label}. Change only the rows that differ.`);
              }}
            >
              <option value="">Pick a kind of day</option>
              {sources.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          className={secondaryButtonClass}
          disabled={rows.filter((r) => r.period.trim()).length < 2}
          onClick={() => {
            setRows((rs) => reverseOrder(rs.filter((r) => r.startsAt)).concat(rs.filter((r) => !r.startsAt)));
            setNote("Reversed: the same times, the periods in the opposite order.");
          }}
        >
          Reverse the order
        </button>
      </div>
      <div className="table-box mt-3">
      <table className="site-table w-full text-sm">
        <thead>
          <tr>
            <th scope="col" className="py-2 pr-2">School period</th>
            <th scope="col" className="py-2 pr-2">Starts</th>
            <th scope="col" className="py-2 pr-2">Ends</th>
            <th scope="col" className="py-2"><span className="sr-only">Remove</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.key} data-testid="times-row">
              <td className="py-1.5 pr-2">
                <input aria-label={`School period, row ${i + 1}`} value={r.period} onChange={(e) => update(r.key, { period: e.target.value })} className={`${inputClass} mt-0`} />
              </td>
              <td className="py-1.5 pr-2">
                <input type="time" aria-label={`${r.period || `Row ${i + 1}`} starts`} value={r.startsAt} onChange={(e) => update(r.key, { startsAt: e.target.value })} className={`${inputClass} mt-0`} />
              </td>
              <td className="py-1.5 pr-2">
                <input type="time" aria-label={`${r.period || `Row ${i + 1}`} ends`} value={r.endsAt} onChange={(e) => update(r.key, { endsAt: e.target.value })} className={`${inputClass} mt-0`} />
              </td>
              <td className="py-1.5">
                <button
                  type="button"
                  aria-label={`Remove ${r.period || `row ${i + 1}`}`}
                  className="rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-200"
                  onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                >
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <button
        type="button"
        className="mt-2 text-sm font-medium text-brand-700 hover:text-brand-800"
        onClick={() => setRows((rs) => [...rs, { key: nextKey++, period: `Period ${rs.length + 1}`, startsAt: "", endsAt: "" }])}
      >
        + Add a period
      </button>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-medium text-slate-600">Paste from the bell schedule</summary>
        <textarea
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          rows={5}
          aria-label="Bell schedule to paste"
          placeholder={"Period 1 8:00 8:50\nP2 8:55 AM - 9:45 AM"}
          className={`${inputClass} font-mono`}
        />
        <button
          type="button"
          className={`${secondaryButtonClass} mt-2`}
          onClick={() => {
            const { rows: parsed, skipped } = parseBellSchedule(paste);
            if (parsed.length === 0) {
              setNote("No rows with a period and two times. Try “Period 3 9:55 10:45”.");
              return;
            }
            setRows(parsed.map((p) => ({ ...p, key: nextKey++ })));
            setNote(`Filled ${parsed.length} ${parsed.length === 1 ? "period" : "periods"}${skipped.length ? `; skipped: ${skipped.join(", ")}` : ""}.`);
          }}
        >
          Fill from paste
        </button>
      </details>
      {note && (
        <p role="status" className="mt-2 text-sm text-slate-600">
          {note}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" className={primaryButtonClass} disabled={pending || (isWeekdays && weekdays.length === 0)} aria-busy={pending} onClick={save}>
          {pending ? "Saving…" : "Save times"}
        </button>
        {set && (
          <button
            type="button"
            className="rounded-md px-2 py-1 text-sm font-medium text-red-700 hover:bg-red-50"
            disabled={pending} aria-busy={pending}
            onClick={async () => {
              if (await askConfirm({ message: `Remove ${dayType.title}'s times for ${weekdaysLabel(set.weekdays).toLowerCase()}?`, action: "Remove times" })) {
                startSave(async () => {
                  const r = await deleteTimeSet(dayType.id, set.weekdays);
                  setResult(r);
                  onDone(r);
                });
              }
            }}
          >
            Remove these times
          </button>
        )}
        {onCancel && (
          <button type="button" className={secondaryButtonClass} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      <Message result={result?.error ? result : null} />
    </fieldset>
  );
}

// Linking periods ------------------------------------------------------------------

function meetsText(schoolPeriodId: string, page: SchoolCalendarPage): string {
  // Kinds of day of their own ("Day A", "Day 3", "Red") with a time for this period, set by set.
  const parts = page.dayTypes
    .filter((d) => d.parentId === null)
    .flatMap((d) =>
      d.sets.flatMap((set) => {
        const t = set.times.find((x) => x.schoolPeriodId === schoolPeriodId);
        if (!t) return [];
        const when = d.sets.length === 1 && set.weekdays.length === 0 ? d.title : `${d.title} (${weekdaysLabel(set.weekdays)})`;
        return [`${when} · ${bellTimeLabel(t.startsAt)}–${bellTimeLabel(t.endsAt)}`];
      }),
    );
  return parts.length > 3 ? `${parts.slice(0, 3).join(", ")}, …` : parts.join(", ");
}

function LinkPeriods({ page }: { page: SchoolCalendarPage }) {
  const [result, setResult] = useState<CalendarActionResult | null>(null);
  const [pending, start] = useTransition();
  if (page.schoolPeriods.length === 0) return null;
  const guesses = page.periods
    .filter((p) => !p.schoolPeriodId)
    .map((p) => ({ p, sp: guessSchoolPeriod(p.section, page.schoolPeriods) }))
    .filter((g) => g.sp);
  return (
    <Section
      title="Link your periods"
      description="Which school period each of your periods is. A period left unlinked keeps working with exact times."
      testId="link-periods"
    >
      {page.periods.length === 0 ? (
        <p className="text-sm text-slate-500">You have no periods this school year.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {page.periods.map((p) => {
            const guess = !p.schoolPeriodId ? guessSchoolPeriod(p.section, page.schoolPeriods) : null;
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2" data-testid="period-link">
                <span className="min-w-40 font-medium text-slate-900">
                  {p.className} · {p.section ?? "Period"}
                </span>
                <select
                  aria-label={`School period for ${p.className} ${p.section ?? ""}`}
                  className={`${inputClass} mt-0 w-auto`}
                  value={p.schoolPeriodId ?? ""}
                  disabled={pending} aria-busy={pending}
                  onChange={(e) => start(async () => setResult(await linkSchoolPeriod(p.id, e.target.value || null)))}
                >
                  <option value="">Not linked</option>
                  {page.schoolPeriods.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.name}
                      {meetsText(sp.id, page) ? ` · ${meetsText(sp.id, page)}` : ""}
                    </option>
                  ))}
                </select>
                {guess && <span className="text-sm text-slate-500">Looks like {guess.name}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {guesses.length > 0 && (
        <button
          type="button"
          className={`${secondaryButtonClass} mt-3`}
          disabled={pending} aria-busy={pending}
          onClick={() =>
            start(async () =>
              setResult(await linkSchoolPeriods(guesses.map((g) => ({ periodId: g.p.id, schoolPeriodId: g.sp!.id })))),
            )
          }
        >
          Link {guesses.length === 1 ? "it" : `all ${guesses.length}`} as guessed
        </button>
      )}
      <Message result={result} testId="link-message" />
    </Section>
  );
}

// The year at a glance -----------------------------------------------------------------

function YearView({ page, calendar, today }: { page: SchoolCalendarPage; calendar: SchoolCalendar; today: string }) {
  const byWhom = use(WhoseCalendar) === "school" ? "by hand" : "by you";
  const first = calendar.firstDay ?? `${calendar.schoolYear.slice(0, 4)}-08-01`;
  const last = calendar.lastDay ?? `${Number(calendar.schoolYear.slice(0, 4)) + 1}-06-30`;
  const months = yearMonths(first, last);
  const [picked, setPicked] = useState<{ from: string; to: string } | null>(null);
  const typeOf = new Map(page.dayTypes.map((d) => [d.id, d]));
  const coming = Object.entries(page.days)
    .filter(([date, d]) => date >= today && (d.dayTypeId === null || typeOf.get(d.dayTypeId)?.color))
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, 6);
  const cell = (date: string) => {
    const d = page.days[date];
    const type = d?.dayTypeId ? typeOf.get(d.dayTypeId) : null;
    const inRange = picked && date >= picked.from && date <= picked.to;
    const label = `${dateLabel(date, { weekday: "long", month: "long", day: "numeric" })}, ${type ? type.title : "no school"}${d?.marked ? `, marked ${byWhom}` : ""}`;
    return (
      <button
        key={date}
        type="button"
        aria-label={label}
        aria-pressed={Boolean(inRange)}
        data-date={date}
        data-testid="year-day"
        onClick={(e) => setPicked(e.shiftKey && picked ? { from: date < picked.from ? date : picked.from, to: date < picked.from ? picked.to : date } : { from: date, to: date })}
        className={`relative flex h-8 w-full items-center justify-center rounded text-xs focus-visible:outline-2 focus-visible:outline-brand-500 ${
          inRange ? "ring-2 ring-brand-500" : ""
        } ${type ? "bg-white font-medium text-slate-800 hover:bg-brand-50" : "bg-slate-100 text-slate-400 hover:bg-slate-200"} ${date === today ? "underline" : ""}`}
      >
        {type ? (type.color ? <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: classColorHex(type.color) }} /> : shortLabel(type.title)) : Number(date.slice(8))}
        {d?.marked && <span aria-hidden="true" className="absolute top-0 right-0 size-0 border-t-[6px] border-l-[6px] border-t-brand-600 border-l-transparent" />}
      </button>
    );
  };
  return (
    <Section title="The year at a glance" description="A short label for each plain kind of day (A for Day A), a dot for special days, grey for no school. Click a day to see it; shift-click to pick a range." testId="year-view">
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {months.map((m) => (
          <div key={m.key}>
            <h3 className="text-sm font-semibold text-slate-900">{m.label}</h3>
            <div className="mt-1 grid grid-cols-7 gap-1 text-center text-xs text-slate-500" aria-hidden="true">
              {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
                <span key={i}>{d}</span>
              ))}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {m.weeks.flat().map((date, i) => (date ? cell(date) : <span key={`b${i}`} />))}
            </div>
          </div>
        ))}
      </div>
      {picked && <DayPanel key={`${picked.from}:${picked.to}`} picked={picked} page={page} calendar={calendar} onClose={() => setPicked(null)} />}
      {coming.length > 0 && (
        <div className="mt-6" data-testid="coming-up">
          <h3 className="text-sm font-semibold text-slate-900">Coming up</h3>
          <ul className="mt-1 space-y-1 text-sm text-slate-700">
            {coming.map(([date, d]) => (
              <li key={date}>
                {dateLabel(date)} · {d.dayTypeId ? typeOf.get(d.dayTypeId)?.title : "No school"}
                {d.marked ? ` (marked ${byWhom})` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}

function DayPanel({ picked, page, calendar, onClose }: { picked: { from: string; to: string }; page: SchoolCalendarPage; calendar: SchoolCalendar; onClose: () => void }) {
  const whose = use(WhoseCalendar);
  const single = picked.from === picked.to;
  const d = page.days[picked.from];
  const type = d?.dayTypeId ? page.dayTypes.find((x) => x.id === d.dayTypeId) : null;
  const [choice, setChoice] = useState<string>(type?.id ?? "none");
  const [result, setResult] = useState<CalendarActionResult | null>(null);
  const [pending, start] = useTransition();
  const meets = (() => {
    if (!single || !type) return [];
    const { times, provisional, from } = timesOn(type, isoWeekday(picked.from), page.dayTypes);
    return page.periods
      .map((p) => ({ p, t: times.find((x) => x.schoolPeriodId === p.schoolPeriodId) }))
      .filter((x) => x.t)
      .map((x) => `${x.p.className} · ${x.p.section ?? ""} · ${bellTimeLabel(x.t!.startsAt)}–${bellTimeLabel(x.t!.endsAt)}${provisional && from ? ` (using ${from.title} times)` : ""}`);
  })();
  return (
    <div className="mt-6 rounded-lg border border-brand-200 bg-brand-50/40 p-4" data-testid="day-panel" role="region" aria-label="The picked day">
      <div className="flex items-start justify-between gap-4">
        <h3 className="font-semibold text-slate-900">
          {single ? dateLabel(picked.from, { weekday: "long", month: "long", day: "numeric" }) : `${dateLabel(picked.from)} – ${dateLabel(picked.to)}`}
        </h3>
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-sm text-slate-600 hover:bg-white" aria-label="Close the day">
          ✕
        </button>
      </div>
      {single && (
        <div className="mt-1 space-y-1 text-sm text-slate-700">
          <p>
            {type ? type.title : "No school"}
            {d?.marked && (whose === "school" ? " · Marked by hand" : " · Marked by you")}
            {d?.eventTitle && d.marked ? ` (the school calendar says ${d.eventTitle})` : ""}
          </p>
          {meets.length > 0 ? (
            <ul className="list-disc pl-5" data-testid="day-meets">
              {meets.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          ) : (
            type && whose !== "school" && <p className="text-slate-500">None of your linked periods meet.</p>
          )}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="block text-sm font-medium text-slate-700">
          Mark {single ? "this day" : "these days"}{whose === "follows" ? " for my classes" : ""}…
          <select value={choice} onChange={(e) => setChoice(e.target.value)} className={inputClass}>
            {page.dayTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
            <option value="none">No school</option>
          </select>
        </label>
        <button
          type="button"
          className={primaryButtonClass}
          disabled={pending} aria-busy={pending}
          onClick={() => start(async () => setResult(await markDays(calendar.id, picked.from, picked.to, choice)))}
        >
          Mark
        </button>
        {(d?.marked || !single) && (calendar.source === "google" || whose === "follows") && (
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={pending} aria-busy={pending}
            onClick={() => start(async () => setResult(await clearMarks(calendar.id, picked.from, picked.to)))}
          >
            {whose === "follows" && single ? "Undo my mark" : "Go back to the school calendar"}
          </button>
        )}
      </div>
      <Message result={result} testId="day-message" />
    </div>
  );
}

// Manual calendars: the usual week ---------------------------------------------------------

function UsualWeek({ page, calendar }: { page: SchoolCalendarPage; calendar: SchoolCalendar }) {
  const [week, setWeek] = useState<string[]>(() => Array(5).fill(page.dayTypes[0]?.id ?? ""));
  const [alternate, setAlternate] = useState(false);
  const [ab, setAb] = useState<[string, string]>([page.dayTypes[0]?.id ?? "", page.dayTypes[1]?.id ?? ""]);
  const [result, setResult] = useState<CalendarActionResult | null>(null);
  const [pending, start] = useTransition();
  if (page.dayTypes.length === 0) return null;
  const options = (
    <>
      {page.dayTypes.map((t) => (
        <option key={t.id} value={t.id}>
          {t.title}
        </option>
      ))}
    </>
  );
  return (
    <Section
      title="The usual week"
      description="Fills every date from the first to the last day of school. Days you marked by hand are kept. Then mark days off and special days on the year view."
      testId="usual-week"
    >
      <div className="grid gap-3 sm:grid-cols-5">
        {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map((day, i) => (
          <label key={day} className="block text-sm font-medium text-slate-700">
            {day}
            <select value={week[i]} onChange={(e) => setWeek((w) => w.map((x, j) => (j === i ? e.target.value : x)))} className={inputClass}>
              {!alternate && options}
              {alternate && <option value={page.dayTypes[0].id}>School</option>}
              <option value="">No school</option>
            </select>
          </label>
        ))}
      </div>
      <label className="mt-4 flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" className="size-4" checked={alternate} onChange={(e) => setAlternate(e.target.checked)} />
        Alternate two kinds of day (A and B) on school days, in date order
      </label>
      {alternate && (
        <div className="mt-2 flex flex-wrap gap-3">
          {[0, 1].map((i) => (
            <label key={i} className="block text-sm font-medium text-slate-700">
              {i === 0 ? "First" : "Then"}
              <select value={ab[i]} onChange={(e) => setAb((x) => (i === 0 ? [e.target.value, x[1]] : [x[0], e.target.value]))} className={inputClass}>
                {options}
              </select>
            </label>
          ))}
        </div>
      )}
      <button
        type="button"
        className={`${primaryButtonClass} mt-4`}
        disabled={pending || !calendar.firstDay || !calendar.lastDay} aria-busy={pending}
        onClick={() => start(async () => setResult(await fillYear(calendar.id, week.map((w) => w || null), alternate ? ab : null)))}
      >
        {pending ? "Filling…" : "Fill the year"}
      </button>
      <Message result={result} testId="fill-message" />
    </Section>
  );
}

// Settings --------------------------------------------------------------------------

function Settings({ calendar, hasMarks }: { calendar: SchoolCalendar; hasMarks: boolean }) {
  const [state, save, saving] = useActionState(saveCalendarSettings, {});
  const [cleared, setCleared] = useState<CalendarActionResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <details className="mt-6 panel px-5 py-4" data-testid="calendar-settings">
      <summary className="cursor-pointer text-base font-semibold text-slate-900">School year settings</summary>
      <form action={save} className="mt-4 grid gap-4 sm:grid-cols-3">
        <input type="hidden" name="calendarId" value={calendar.id} />
        <label className="block text-sm font-medium text-slate-700">
          First day of school
          <input type="date" name="firstDay" defaultValue={calendar.firstDay ?? ""} className={inputClass} />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Last day of school
          <input type="date" name="lastDay" defaultValue={calendar.lastDay ?? ""} className={inputClass} />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Time zone
          <ZoneSelect name="timeZone" value={calendar.timeZone} />
        </label>
        <div className="sm:col-span-3">
          <button type="submit" className={secondaryButtonClass} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </button>
          <Message result={state} />
        </div>
      </form>
      {hasMarks && calendar.source === "google" && (
        <div className="mt-4 border-t border-slate-100 pt-4">
          <button
            type="button"
            className="text-sm font-medium text-red-700 hover:text-red-800"
            disabled={pending} aria-busy={pending}
            onClick={async () => {
              if (await askConfirm({ message: "Clear every day you marked by hand and use the school calendar?", action: "Clear my marks", danger: true })) start(async () => setCleared(await clearMarks(calendar.id, null, null)));
            }}
          >
            Clear my marks and use the school calendar
          </button>
          <Message result={cleared} />
        </div>
      )}
    </details>
  );
}
