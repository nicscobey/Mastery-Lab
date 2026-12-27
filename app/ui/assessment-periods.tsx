"use client";

import { browserZone, daysLater } from "@/lib/day-later";
import { reach } from "@/app/ui/reach";
import { CanvasDueNote } from "@/app/ui/canvas-due-note";
import { Caret } from "@/app/ui/caret";
import Link from "next/link";
import { Fragment, useId, useMemo, useState } from "react";
import { useFollow } from "@/app/ui/use-follow";
import { DateTimeInput } from "@/app/ui/date-time-input";
import { GoToTab, useLiveSettings } from "@/app/ui/assessment-shell";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { AssignedWho, NeverSeeIt, OtherDatesRows, useWhoPlan, WhoCell } from "@/app/ui/who";
import { useInBrowser } from "@/app/ui/local-time";
import { ConfirmDates, useWorkDates } from "@/app/ui/confirm-dates";
import { bothSaves, SavedCheck, useAutosave } from "@/app/ui/save-status";
import { AssignButton, MissingDue, useAssignedToast } from "@/app/ui/assign-button";
import {
  assignAssessment,
  meetingFor,
  nextMeetingAfter,
  quickFill,
  saveAssessmentPeriod,
  type Meeting,
  type PeriodOverrides,
  type PeriodRowInput,
} from "@/lib/assessment-actions";
import {
  assignSummary,
  CALCULATOR_CHOICES,
  classMinutes,
  datesProblem,
  dayText,
  meetingTimeText,
  periodDifferences,
  QUICK_FILL_LABELS,
  shortClassWarning,
  type AfterLock,
  type AssessmentTab,
  type Calculator,
  type DueRule,
  type PeriodSettings,
  type QuickFill,
} from "@/lib/assessment-page";
import type { SchoolDays } from "@/lib/assessment-data";
import { RESULTS_RELEASE_LABELS, type ResultsRelease } from "@/lib/gradebook";
import { dateLabel, todayIn, yearMonths } from "@/lib/school-calendar";

// The Periods & dates tab for assessments (docs/one-page-builder-design.md
// §5; docs/due-days-design.md §2.4–§2.5, §4.2–§4.4). Top to bottom: what
// stops assigning (with a button to fix it), the periods already assigned
// (each row edited in place; its dates wait for a click), then for the others:
// "Assign to" chips, "Same dates for every period", quick fill from each
// period's own school calendar and bell times, the dates table (Opens, Due,
// Grade locks; one row, or one per period), after the grade locks, and the
// footer with "Assign to N periods". Times are typed in the browser's zone;
// school times under each row are in the school's zone. Without a school
// calendar: the date-and-time fields only, and a link to set one up.

type Sheet = { id: string; title: string };
export type Blocker = { text: string; tab: AssessmentTab; button: string };
export type PeriodChoice = { id: string; label: string; linked: boolean; timeZone: string | null };
/** An assigned row as the tab shows it; `actions`: Live view, Results, Close now… rendered by the page. */
export type AssignedRowView = {
  id: string;
  periodId: string;
  label: string;
  opensAt: string;
  dueAt: string | null;
  locksAt: string | null;
  afterLock: AfterLock;
  dueDay: string | null;
  rule: DueRule | null;
  settings: PeriodSettings;
  opened: boolean;
  archived: boolean;
  linked: boolean;
  countsText: string;
  /** Results released by hand already. */
  released: boolean;
  /** Past its close (Grade locks, or Due without one), or closed with Close now. */
  closed: boolean;
  actions: React.ReactNode;
};

/** The plan for one period not assigned yet. */
type Plan = {
  opensAt: string | null;
  dueAt: string | null;
  locksAt: string | null;
  dueDay: string | null;
  rule: DueRule | null;
  meeting: Meeting | null;
  note: string | null;
  /** Null: the item's settings (it follows the Settings tab); set once changed here. */
  settings: PeriodSettings | null;
};

export function AssessmentPeriodsTab({
  courseId,
  testId,
  now,
  timeLimit: pageTimeLimit,
  item: pageItem,
  sheets,
  blockers,
  unassigned,
  assigned,
  schoolDays,
  hasCalendar,
  canvasDue,
  archived,
}: {
  courseId: string;
  testId: string;
  /** The server's clock when the page was made (ms). */
  now: number;
  timeLimit: number;
  /** The item's settings every period copies (§4.3). */
  item: PeriodSettings;
  sheets: Sheet[];
  blockers: Blocker[];
  unassigned: PeriodChoice[];
  assigned: AssignedRowView[];
  schoolDays: SchoolDays | null;
  /** At least one of the class's periods is linked to a school period. */
  hasCalendar: boolean;
  /** When it was due in Canvas, if that's still to come. */
  canvasDue: string | null;
  archived: boolean;
}) {
  const inBrowser = useInBrowser();
  // The Settings tab's values as the teacher changes them (no reload in between).
  const { live } = useLiveSettings();
  const timeLimit = live?.timeLimit ?? pageTimeLimit;
  const item = live?.item ?? pageItem;
  const sheetTitle = (id: string) => sheets.find((s) => s.id === id)?.title ?? id;
  if (!inBrowser) return <div className="h-64 panel" aria-busy="true" data-drawing="" />;
  return (
    <div className="space-y-6" data-testid="periods-tab">
      {blockers.length > 0 && !archived && (
        <div role="alert" className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="blockers">
          {blockers.map((b) => (
            <p key={b.text} className="flex flex-wrap items-center gap-3">
              <span>{b.text}</span>
              <GoToTab tab={b.tab} className={secondaryButtonClass}>
                {b.button}
              </GoToTab>
            </p>
          ))}
        </div>
      )}

      {assigned.length > 0 && (
        <section aria-labelledby="assigned-heading" className="panel">
          <h2 id="assigned-heading" className="bar px-5 py-3 text-xl font-bold">
            Dates and settings by period
          </h2>
          <ul className="divide-y divide-slate-100" data-testid="assigned-rows">
            {assigned.map((r) => (
              // A new key when it closes (Close now): the row starts again from what was saved, Due included.
              <AssignedRow key={`${r.id}:${r.closed}`} courseId={courseId} row={r} item={item} sheets={sheets} sheetTitle={sheetTitle} now={now} testArchived={archived} />
            ))}
          </ul>
        </section>
      )}

      {archived ? (
        <p className="text-sm text-slate-600">It&rsquo;s archived, so it can&rsquo;t be assigned to more periods.</p>
      ) : unassigned.length === 0 ? (
        assigned.length > 0 && <p className="text-sm text-slate-600" data-testid="all-assigned">It&rsquo;s assigned to every period in this class.</p>
      ) : (
        <AssignPlanner
          courseId={courseId}
          testId={testId}
          now={now}
          timeLimit={timeLimit}
          item={item}
          sheets={sheets}
          sheetTitle={sheetTitle}
          periods={unassigned}
          schoolDays={schoolDays}
          hasCalendar={hasCalendar}
          blocked={blockers.length > 0}
          canvasDue={canvasDue}
          more={assigned.length > 0}
        />
      )}
    </div>
  );
}

// Assigning ------------------------------------------------------------------------

function AssignPlanner({
  courseId,
  testId,
  now,
  timeLimit,
  item,
  sheets,
  sheetTitle,
  periods,
  schoolDays,
  hasCalendar,
  blocked,
  canvasDue,
  more,
}: {
  courseId: string;
  testId: string;
  now: number;
  timeLimit: number;
  item: PeriodSettings;
  sheets: Sheet[];
  sheetTitle: (id: string) => string;
  periods: PeriodChoice[];
  schoolDays: SchoolDays | null;
  hasCalendar: boolean;
  blocked: boolean;
  canvasDue: string | null;
  more: boolean;
}) {
  const id = useId();
  const assigned = useAssignedToast(courseId, "test");
  // Nothing ticked in advance: the teacher picks who gets it.
  const who = useWhoPlan("test");
  const [chosen, setChosen] = useState<string[]>(() => periods.flatMap((p) => (p.id === who.start ? [p.id] : [])));
  const [same, setSame] = useState(true);
  const [plans, setPlans] = useState<Record<string, Plan>>(() =>
    Object.fromEntries(periods.map((p) => [p.id, { opensAt: null, dueAt: canvasDue, locksAt: null, dueDay: null, rule: null, meeting: null, note: null, settings: null }])),
  );
  const [afterLock, setAfterLock] = useState<AfterLock>("closed");
  const [fill, setFill] = useState<QuickFill | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rows = periods.filter((p) => chosen.includes(p.id));
  const first = rows[0] ? plans[rows[0].id] : null;
  const assignRows = rows.map((p) => ({ label: p.label, opensAt: plans[p.id].opensAt, dueAt: plans[p.id].dueAt }));
  const anyLinked = (rows.length ? rows : periods).some((p) => p.linked);
  const zone = rows.find((p) => p.timeZone)?.timeZone ?? undefined;
  const problems = rows.map((p) => ({ p, problem: datesProblem(plans[p.id], now) })).filter((x) => x.problem);
  const anyLock = rows.some((p) => plans[p.id].locksAt);
  const whoProblem = rows.map((p) => who.problem(p.id, plans[p.id], now)).find(Boolean) ?? null;

  const update = (ids: string[], change: (plan: Plan) => Plan) =>
    setPlans((cur) => ({ ...cur, ...Object.fromEntries(ids.map((pid) => [pid, change(cur[pid])])) }));

  async function runFill(kind: QuickFill, day: string | null = null) {
    setBusy(kind);
    setError(null);
    const r = await quickFill(courseId, rows.map((p) => p.id), kind, day);
    setBusy(null);
    if (r.error || !r.rows) return setError(r.error ?? "Couldn't fill the dates.");
    setFill(kind);
    setPicking(false);
    setPlans((cur) => {
      const next = { ...cur };
      for (const x of r.rows!) {
        next[x.periodId] = {
          ...cur[x.periodId],
          opensAt: x.opensAt,
          dueAt: x.dueAt,
          dueDay: x.dueDay,
          rule: x.rule,
          meeting: x.meeting,
          note: x.note,
          // Keep a lock the teacher set, if it still comes after Due.
          locksAt: cur[x.periodId].locksAt && x.dueAt && Date.parse(cur[x.periodId].locksAt!) >= Date.parse(x.dueAt) ? cur[x.periodId].locksAt : null,
        };
      }
      return next;
    });
    // Different dates per period (A/B days, a period that doesn't meet): one row each.
    const dues = new Set(r.rows.map((x) => x.dueAt ?? ""));
    if (dues.size > 1 || r.rows.some((x) => x.note)) setSame(false);
  }

  async function assign() {
    setBusy("assign");
    setError(null);
    const input: PeriodRowInput[] = rows.map((p) => {
      const plan = plans[p.id];
      return {
        periodId: p.id,
        opensAt: plan.opensAt,
        dueAt: plan.dueAt,
        locksAt: plan.locksAt,
        afterLock,
        dueDay: plan.dueDay,
        rule: plan.rule,
        settings: plan.settings ? overridesOf(item, plan.settings) : null,
        ...who.payload(p.id, plan),
      };
    });
    const r = await reach(assignAssessment(courseId, testId, input));
    setBusy(null);
    if (r.error) return setError(r.error);
    assigned(r.message ?? "Assigned.", r.assignedIds ?? []);
  }

  // A cell typed by hand: that row's time is "Set by hand" (never moved by the calendar).
  const typed = (ids: string[], field: "opensAt" | "dueAt" | "locksAt", value: string | null) => {
    setFill(null);
    update(ids, (plan) => ({
      ...plan,
      [field]: value,
      ...(field === "locksAt" ? {} : { rule: plan.rule ? ("exact" as const) : null, dueDay: null, note: null, meeting: field === "dueAt" ? null : plan.meeting }),
    }));
    if (field === "dueAt" && value) {
      for (const pid of ids) {
        const p = periods.find((x) => x.id === pid);
        if (!p?.linked || !p.timeZone) continue;
        const day = todayIn(p.timeZone, new Date(value));
        void meetingFor(courseId, pid, day).then((r) => {
          if (r.meeting === undefined) return;
          update([pid], (plan) =>
            plan.dueAt !== value
              ? plan
              : { ...plan, meeting: r.meeting && r.meeting.meetsOn === day ? r.meeting : null, note: r.meeting && r.meeting.meetsOn === day ? null : `No class ${dateLabel(day)}.` },
          );
        });
      }
    }
  };

  async function plusOneDay(pid: string) {
    const plan = plans[pid];
    const p = periods.find((x) => x.id === pid);
    if (plan.rule && plan.rule !== "exact" && plan.dueDay && p?.linked) {
      setBusy(`plus-${pid}`);
      const r = await nextMeetingAfter(courseId, pid, plan.dueDay);
      setBusy(null);
      if (r.error) return setError(r.error);
      if (!r.meeting) return update([pid], (x) => ({ ...x, note: "Doesn't meet again this school year." }));
      const m = r.meeting;
      const shift = (iso: string | null, from: string | null, to: string) => (iso && from ? new Date(Date.parse(iso) + Date.parse(to) - Date.parse(from)).toISOString() : null);
      update([pid], (x) =>
        x.rule === "end_of_class"
          ? { ...x, opensAt: m.startsAt, dueAt: m.endsAt, dueDay: m.meetsOn, meeting: m, note: null, locksAt: shift(x.locksAt, x.dueAt, m.endsAt) }
          : { ...x, dueAt: m.startsAt, dueDay: m.meetsOn, meeting: m, note: null, locksAt: shift(x.locksAt, x.dueAt, m.startsAt) },
      );
      return;
    }
    const day = (iso: string | null) => (iso ? daysLater(iso, 1, browserZone()) : null);
    update([pid], (x) => ({ ...x, opensAt: day(x.opensAt), dueAt: day(x.dueAt), locksAt: day(x.locksAt), meeting: null }));
  }

  const blockedReason = blocked
    ? "Fix what's listed above first."
    : rows.length === 0
      ? "Choose at least one period."
      : problems.length > 0
        ? same
          ? problems[0].problem
          : `${problems[0].p.label}: ${problems[0].problem}`
        : whoProblem;

  return (
    <section id="assign-planner" aria-labelledby={`${id}-heading`} className="scroll-mt-24 space-y-5 panel p-5" data-testid="assign-planner">
      <h2 id={`${id}-heading`} className="panel-title">
        {more ? "Assign to more periods" : "Assign"}
      </h2>

      <fieldset>
        <legend className="text-sm font-medium text-slate-700">Assign to:</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {periods.map((p) => {
            const on = chosen.includes(p.id);
            return (
              <label
                key={p.id}
                className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-sm ${on ? "border-brand-500 bg-brand-50 text-brand-900" : "border-slate-300 text-slate-700"}`}
              >
                <input
                  type="checkbox"
                  checked={on}
                  data-testid="assign-period"
                  onChange={(e) => setChosen((cur) => (e.target.checked ? periods.map((x) => x.id).filter((x) => x === p.id || cur.includes(x)) : cur.filter((x) => x !== p.id)))}
                  className="accent-brand-600"
                />
                {p.label}
              </label>
            );
          })}
        </div>
      </fieldset>

      {rows.length > 1 && (
        <label className="flex items-center gap-2 text-sm text-slate-800">
          <input type="checkbox" role="switch" checked={same} onChange={(e) => setSame(e.target.checked)} className="size-4 accent-brand-600" data-testid="same-dates" />
          Same dates for every period
        </label>
      )}

      {anyLinked ? (
        <div>
          <p className="text-sm font-medium text-slate-700">Quick fill</p>
          <p className="text-xs text-slate-500">From each period&rsquo;s own school calendar and bell times, so A-day and B-day periods get their own dates.</p>
          <div className="mt-2 flex flex-wrap gap-2" data-testid="quick-fill">
            <button type="button" className={secondaryButtonClass} disabled={busy !== null || rows.length === 0} onClick={() => void runFill("next_class")}>
              {busy === "next_class" ? "Filling…" : QUICK_FILL_LABELS.next_class}
            </button>
            <button
              type="button"
              className={secondaryButtonClass}
              aria-expanded={picking}
              disabled={busy !== null || rows.length === 0 || !schoolDays}
              onClick={() => setPicking((v) => !v)}
            >
              {QUICK_FILL_LABELS.on_day} <Caret open={picking} />
            </button>
            <button type="button" className={secondaryButtonClass} disabled={busy !== null || rows.length === 0} onClick={() => void runFill("take_home")}>
              {busy === "take_home" ? "Filling…" : QUICK_FILL_LABELS.take_home}
            </button>
          </div>
          {picking && schoolDays && <MonthPicker days={schoolDays} busy={busy === "on_day"} onPick={(day) => void runFill("on_day", day)} onClose={() => setPicking(false)} />}
        </div>
      ) : (
        <p className="text-sm text-slate-600" data-testid="no-calendar">
          Type the dates and times below.{" "}
          {!hasCalendar && (
            <Link href="/profile/school-calendar" className="font-medium text-brand-700 hover:text-brand-800">
              Set up your school calendar
            </Link>
          )}
          {!hasCalendar ? " to fill them from your bell schedule." : " These periods aren't linked to a school period."}
        </p>
      )}

      {rows.length > 0 && canvasDue && rows.some((p) => plans[p.id].dueAt === canvasDue) && <CanvasDueNote dueAt={canvasDue} />}
      {rows.length > 0 && (
        <div className="table-box">
          <table className="site-table w-full min-w-[52rem] text-sm" data-testid="dates-table">
            <thead>
              <tr>
                <th className="py-2 pr-3">Period</th>
                {who.ready && <th className="py-2 pr-3">Who gets it</th>}
                <th className="py-2 pr-3">Opens <span className="font-normal">(optional)</span></th>
                <th className="py-2 pr-3">Due</th>
                <th className="py-2 pr-3">Grade locks <span className="font-normal">(optional)</span></th>
                <th className="py-2">
                  <span className="sr-only">More</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {same && first ? (
                <>
                  <PlanRow
                    who={who.ready && <WhoCell plan={who} periods={rows} />}
                    label={rows.length === 1 ? rows[0].label : `All ${rows.length} periods`}
                    plan={first}
                    details={rows.map((p) => ({ label: rows.length > 1 ? p.label : null, plan: plans[p.id], zone: p.timeZone }))}
                    timeLimit={timeLimit}
                    onType={(field, v) => typed(rows.map((p) => p.id), field, v)}
                    onPlusOne={null}
                    settings={null}
                  />
                  <OtherDatesRows plan={who} periods={rows} end={1} />
                </>
              ) : (
                rows.map((p) => (
                  <Fragment key={p.id}>
                    <PlanRow
                      who={who.ready && <WhoCell plan={who} periods={[p]} />}
                      label={p.label}
                      plan={plans[p.id]}
                      details={[{ label: null, plan: plans[p.id], zone: p.timeZone }]}
                      timeLimit={timeLimit}
                      onType={(field, v) => typed([p.id], field, v)}
                      onPlusOne={plans[p.id].dueAt ? () => void plusOneDay(p.id) : null}
                      plusBusy={busy === `plus-${p.id}`}
                      settings={
                        <PeriodSettingsPopover
                          label={p.label}
                          item={item}
                          value={plans[p.id].settings ?? item}
                          sheets={sheets}
                          sheetTitle={sheetTitle}
                          onChange={(s) => update([p.id], (x) => ({ ...x, settings: periodDifferences(item, s, sheetTitle).length === 0 ? null : s }))}
                        />
                      }
                    />
                    <OtherDatesRows plan={who} periods={[p]} end={1} />
                  </Fragment>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <fieldset disabled={!anyLock}>
        <legend className="text-sm font-medium text-slate-700">After the grade locks</legend>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-slate-800">
          <label className="flex items-center gap-2">
            <input type="radio" name={`${id}-after`} checked={afterLock === "closed"} onChange={() => setAfterLock("closed")} className="accent-brand-600" />
            It closes
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name={`${id}-after`} checked={afterLock === "practice"} onChange={() => setAfterLock("practice")} className="accent-brand-600" />
            Students can retake it for practice
          </label>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {anyLock
            ? "Until the grade locks, students can still start it (late). Practice retakes come in a later update; your choice is saved."
            : "No grade lock: it closes when it's due."}
        </p>
      </fieldset>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" data-testid="assign-error">
          {error}
        </p>
      )}

      <MissingDue rows={assignRows} now={now} />

      {rows.length > 0 && <NeverSeeIt plan={who} />}
      <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-600" data-testid="assign-summary">
          {/* The reason Assign is off shows once, under the button (assign-blocked). */}
          {assignSummary(rows.map((p) => ({ label: p.label, dueAt: plans[p.id].dueAt })), fill, zone)}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <GoToTab tab="settings" className={secondaryButtonClass}>
            ← Settings
          </GoToTab>
          <AssignButton
            rows={assignRows}
            now={now}
            blocked={busy !== null && busy !== "assign" ? "Filling the dates…" : blockedReason}
            busy={busy === "assign"}
            students={who.count(rows.map((p) => p.id))}
            onAssign={() => void assign()}
            where={{ courseId, kind: "test", itemId: testId }}
          />
        </div>
      </div>
      {blockedReason && (
        <p className="text-right text-xs text-slate-500" data-testid="assign-blocked">
          {blockedReason}
        </p>
      )}
      {who.popUp}
    </section>
  );
}

/** Only what differs from the item (null: the item's settings). */
function overridesOf(item: PeriodSettings, s: PeriodSettings): PeriodOverrides | null {
  const o: PeriodOverrides = {};
  if ([...item.sheets].sort().join() !== [...s.sheets].sort().join()) o.reference_sheet_ids = s.sheets;
  if (item.calculator !== s.calculator) o.calculator = s.calculator;
  if (item.release !== s.release) o.results_release = s.release;
  if (item.showAnswers !== s.showAnswers) o.show_answers = s.showAnswers;
  return Object.keys(o).length ? o : null;
}

function PlanRow({
  label,
  who,
  plan,
  details,
  timeLimit,
  onType,
  onPlusOne,
  plusBusy = false,
  settings,
}: {
  label: string;
  /** Who gets it (null: the class's students couldn't be read). */
  who: React.ReactNode;
  plan: Plan;
  /** Each period's school time and warnings, shown under the label. */
  details: { label: string | null; plan: Plan; zone: string | null }[];
  timeLimit: number;
  onType: (field: "opensAt" | "dueAt" | "locksAt", value: string | null) => void;
  onPlusOne: (() => void) | null;
  plusBusy?: boolean;
  settings: React.ReactNode;
}) {
  return (
    <tr className="align-top" data-testid="plan-row">
      <th scope="row" className="py-3 pr-3 text-left font-normal">
        <span className="font-semibold whitespace-nowrap text-slate-900">{label}</span>
        <ul className="mt-1 space-y-0.5 text-xs">
          {details.map((d, i) => (
            <SchoolTime key={i} label={d.label} plan={d.plan} zone={d.zone} timeLimit={timeLimit} />
          ))}
        </ul>
      </th>
      {who && <td className="py-3 pr-3">{who}</td>}
      <td className="py-3 pr-3">
        <DateTimeInput label={`Opens, ${label}`} value={plan.opensAt} onChange={(v) => onType("opensAt", v)} placeholder="When you assign" />
      </td>
      <td className="py-3 pr-3">
        <DateTimeInput label={`Due, ${label}`} value={plan.dueAt} onChange={(v) => onType("dueAt", v)} placeholder="Open until you close it" testId="due-input" />
      </td>
      <td className="py-3 pr-3">
        <DateTimeInput label={`Grade locks, ${label}`} value={plan.locksAt} onChange={(v) => onType("locksAt", v)} placeholder="Never" />
      </td>
      <td className="space-y-1 py-3 text-right">
        {onPlusOne && (
          <button type="button" className="rounded-md px-2 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50" onClick={onPlusOne} disabled={plusBusy} data-testid="plus-one-day">
            {plusBusy ? "…" : "+1 day"}
          </button>
        )}
        {settings}
      </td>
    </tr>
  );
}

/** "Day A · 8:05–9:00 AM", warnings ("Minimum Day: 35 minutes…"), or a note. */
function SchoolTime({ label, plan, zone, timeLimit }: { label: string | null; plan: Plan; zone: string | null; timeLimit: number }) {
  const m = plan.meeting;
  const warning = m && plan.rule === "end_of_class" ? shortClassWarning(m.dayTitle, classMinutes(m.startsAt, m.endsAt), timeLimit) : null;
  if (!m && !plan.note && plan.rule !== "exact") return null;
  return (
    <li data-testid="school-time">
      {label && <span className="font-medium text-slate-700">{label}: </span>}
      {m && zone && (
        <span className="text-slate-600">
          {[m.dayTitle, dayText(m.startsAt, zone), meetingTimeText(m.startsAt, m.endsAt, zone)].filter(Boolean).join(" · ")}
        </span>
      )}
      {plan.rule === "exact" && !m && <span className="text-slate-500">Set by hand</span>}
      {m?.provisional && <span className="block text-amber-700">Bell times for this kind of day aren&rsquo;t set yet: using its usual day&rsquo;s.</span>}
      {warning && (
        <span className="block text-amber-700" data-testid="short-class">
          {warning}
        </span>
      )}
      {plan.note && (
        <span className="block text-amber-700" data-testid="fill-note">
          {plan.note}
        </span>
      )}
    </li>
  );
}

/** "In class on… ▾": a month at a time; school days show their kind ("A", "B"), days without school can't be picked. */
export function MonthPicker({ days, busy, onPick, onClose }: { days: SchoolDays; busy: boolean; onPick: (day: string) => void; onClose: () => void }) {
  const months = useMemo(() => yearMonths(days.from, days.to), [days.from, days.to]);
  const [index, setIndex] = useState(0);
  const month = months[index];
  if (!month) return null;
  return (
    <div
      className="mt-3 w-full max-w-sm panel p-3"
      data-testid="month-picker"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div className="flex items-center justify-between">
        <button type="button" aria-label="Previous month" className="rounded px-2 py-1 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-500" disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>
          ‹
        </button>
        <p className="text-sm font-semibold text-slate-900" aria-live="polite">
          {month.label}
        </p>
        <button
          type="button"
          aria-label="Next month"
          className="rounded px-2 py-1 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-500"
          disabled={index === months.length - 1}
          onClick={() => setIndex((i) => i + 1)}
        >
          ›
        </button>
      </div>
      <table className="mt-2 w-full table-fixed text-center text-xs">
        <thead>
          <tr className="text-slate-500">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
              <th key={d} scope="col" className="py-1 font-medium">
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {month.weeks.map((week, w) => (
            <tr key={w}>
              {week.map((date, i) => {
                if (!date) return <td key={i} />;
                const day = days.days[date];
                const open = date >= days.from && date <= days.to && Boolean(day);
                return (
                  <td key={date} className="p-0.5">
                    <button
                      type="button"
                      disabled={!open || busy}
                      onClick={() => onPick(date)}
                      aria-label={`${dateLabel(date, { weekday: "long", month: "long", day: "numeric" })}${day ? `, ${day.title}` : ", no school"}`}
                      data-date={date}
                      className={`flex h-10 w-full flex-col items-center justify-center rounded-md ${
                        open ? "text-slate-900 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600" : "text-slate-300"
                      }`}
                    >
                      <span>{Number(date.slice(8))}</span>
                      {day && <span className="text-xs leading-none text-brand-700">{day.short}</span>}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-xs text-slate-500">Each period gets its own class on that day (or its next class after it).</p>
    </div>
  );
}

/** "Settings" on one period's row: what it does differently (§5.4). */
function PeriodSettingsPopover({
  label,
  item,
  value,
  sheets,
  sheetTitle,
  onChange,
  disabled = false,
  saved,
}: {
  label: string;
  item: PeriodSettings;
  value: PeriodSettings;
  sheets: Sheet[];
  sheetTitle: (id: string) => string;
  onChange: (next: PeriodSettings) => void;
  disabled?: boolean;
  saved?: React.ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const diffs = periodDifferences(item, value, sheetTitle);
  return (
    <div className="text-left">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        className="rounded-md px-2 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50"
        onClick={() => setOpen((v) => !v)}
        data-testid="period-settings-button"
      >
        Settings
      </button>
      {diffs.length > 0 && (
        <span className="ml-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800" title={diffs.join(" · ")} data-testid="custom-settings">
          Custom settings
        </span>
      )}
      {open && (
        <div id={`${id}-panel`} role="group" aria-label={`Settings for ${label}`} className="mt-2 w-72 space-y-3 rounded-lg border border-slate-200 bg-white p-3 text-sm shadow-lg">
          <p className="text-xs text-slate-500">Only for {label}. Everything else follows the Settings tab.</p>
          <fieldset disabled={disabled}>
            <legend className="text-xs font-medium text-slate-700">Reference sheets</legend>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
              {sheets.map((s) => (
                <label key={s.id} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={value.sheets.includes(s.id)}
                    onChange={(e) => onChange({ ...value, sheets: sheets.map((x) => x.id).filter((x) => (x === s.id ? e.target.checked : value.sheets.includes(x))) })}
                    className="accent-brand-600"
                  />
                  {s.title}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset disabled={disabled}>
            <legend className="text-xs font-medium text-slate-700">Calculator</legend>
            <div className="mt-1 flex gap-3">
              {CALCULATOR_CHOICES.map(([v, l]) => (
                <label key={v} className="flex items-center gap-1.5">
                  <input type="radio" name={`${id}-calc`} checked={value.calculator === v} onChange={() => onChange({ ...value, calculator: v as Calculator })} className="accent-brand-600" />
                  {l}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="text-xs font-medium text-slate-700">Show scores</legend>
            <div className="mt-1 space-y-1">
              {RESULTS_RELEASE_LABELS.map(([v, l]) => (
                <label key={v} className="flex items-center gap-1.5">
                  <input type="radio" name={`${id}-release`} checked={value.release === v} onChange={() => onChange({ ...value, release: v as ResultsRelease })} className="accent-brand-600" />
                  {v === "after_close" ? "After it closes" : l}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={value.showAnswers} onChange={(e) => onChange({ ...value, showAnswers: e.target.checked })} className="accent-brand-600" />
            Also show which answers were right
          </label>
          <div className="flex items-center justify-between gap-2">
            {diffs.length > 0 ? (
              <button type="button" className="text-xs font-medium text-brand-700 underline" disabled={disabled} onClick={() => onChange(item)}>
                Same as the Settings tab
              </button>
            ) : (
              <span />
            )}
            {saved}
            <button type="button" className={secondaryButtonClass} onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// An assigned period, edited in place (§5.3) -------------------------------------------

type RowDates = Pick<PeriodRowInput, "opensAt" | "dueAt" | "locksAt" | "afterLock" | "dueDay" | "rule">;

function AssignedRow({
  courseId,
  row,
  item,
  sheets,
  sheetTitle,
  now,
  testArchived,
}: {
  courseId: string;
  row: AssignedRowView;
  item: PeriodSettings;
  sheets: Sheet[];
  sheetTitle: (id: string) => string;
  now: number;
  testArchived: boolean;
}) {
  const [settings, setSettings] = useState(row.settings);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The settings as last saved here.
  const [seenSettings, setSeenSettings] = useState(row.settings);
  const send = async (d: RowDates, s: PeriodSettings, was: RowDates) => {
    const whole = (dates: RowDates, x: PeriodSettings) => ({
      ...dates,
      settings: { reference_sheet_ids: x.sheets, calculator: x.calculator, results_release: x.release, show_answers: x.showAnswers },
    });
    const r = await saveAssessmentPeriod(courseId, row.id, whole(d, s), whole(was, seenSettings));
    if (!r.error) setSeenSettings(s);
    return r;
  };
  // Dates wait for a click; the Settings pop-up saves as it changes, with the dates students have.
  const work = useWorkDates<RowDates>(
    { opensAt: row.opensAt, dueAt: row.dueAt, locksAt: row.locksAt, afterLock: row.afterLock, dueDay: row.dueDay, rule: row.rule },
    (d, was) => send(d, settings, was),
  );
  const save = useAutosave((s: PeriodSettings) => send(work.saved, s, work.saved));
  useFollow(row.settings, (s) => {
    setSettings(s);
    setSeenSettings(s);
  }, save.state === "saving");
  const value = work.dates;
  const problem = work.waiting ? datesProblem(value, now, { assigned: true }) : null;
  const readOnly = row.archived || testArchived;
  const change = (next: RowDates) => work.change(next);
  const typed = (field: "opensAt" | "dueAt" | "locksAt", v: string | null) => {
    setNote(null);
    change({ ...value, [field]: v, ...(field === "locksAt" ? {} : { rule: value.rule ? ("exact" as const) : null, dueDay: null }) });
  };

  async function plusOneDay() {
    if (value.rule && value.rule !== "exact" && value.dueDay && row.linked) {
      setBusy(true);
      const r = await nextMeetingAfter(courseId, row.periodId, value.dueDay);
      setBusy(false);
      if (r.error) return setNote(r.error);
      if (!r.meeting) return setNote("Doesn't meet again this school year.");
      const m = r.meeting;
      const to = value.rule === "end_of_class" ? m.endsAt : m.startsAt;
      const locksAt = value.locksAt && value.dueAt ? new Date(Date.parse(value.locksAt) + Date.parse(to) - Date.parse(value.dueAt)).toISOString() : null;
      setNote(`${m.dayTitle ? `${m.dayTitle} · ` : ""}${dateLabel(m.meetsOn)}`);
      change({ ...value, opensAt: value.rule === "end_of_class" && !row.opened ? m.startsAt : value.opensAt, dueAt: to, dueDay: m.meetsOn, locksAt });
      return;
    }
    const day = (iso: string | null) => (iso ? daysLater(iso, 1, browserZone()) : null);
    change({ ...value, opensAt: row.opened ? value.opensAt : day(value.opensAt), dueAt: day(value.dueAt), locksAt: day(value.locksAt) });
  }

  return (
    <li id={`period-${row.id}`} className="scroll-mt-24 space-y-2 px-5 py-4 text-sm target:bg-brand-50" data-testid="test-period-row" data-period-test-id={row.id}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold text-slate-900">{row.label}</span>
        {row.archived && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">Archived</span>}
        {row.closed && !row.archived && (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700" data-testid="row-closed">
            Closed
          </span>
        )}
        <span className="text-slate-600" data-testid="test-period-counts">
          {row.countsText}
        </span>
        <span className="text-xs text-slate-500" data-testid="row-rule">
          {value.rule === "end_of_class"
            ? "In class · follows the school calendar"
            : value.rule === "start_of_class"
              ? "Take-home · due at the start of class · follows the school calendar"
              : value.rule === "exact"
                ? "Set by hand"
                : null}
        </span>
        <SavedCheck {...bothSaves(save, { state: work.state, error: null })} />
      </div>
      <AssignedWho courseId={courseId} assignmentId={row.id} periodId={row.periodId} label={row.label} usual={row} disabled={readOnly} />
      {!readOnly && (
        <div className="flex flex-wrap items-start gap-3">
          <div>
            <span className="block text-xs text-slate-500">Opens</span>
            <DateTimeInput label={`Opens, ${row.label}`} value={value.opensAt} onChange={(v) => v && typed("opensAt", v)} disabled={row.opened} />
          </div>
          <div>
            <span className="block text-xs text-slate-500">Due</span>
            <DateTimeInput
              label={`Due, ${row.label}`}
              value={value.dueAt}
              onChange={(v) => typed("dueAt", v)}
              placeholder="Open until you close it"
              testId="row-due"
            />
          </div>
          <div>
            <span className="block text-xs text-slate-500">Grade locks</span>
            <DateTimeInput label={`Grade locks, ${row.label}`} value={value.locksAt} onChange={(v) => typed("locksAt", v)} placeholder="Never" />
          </div>
          {(value.dueAt || value.opensAt) && (
            <button type="button" className="mt-6 rounded-md px-2 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50" disabled={busy} onClick={() => void plusOneDay()} data-testid="plus-one-day">
              {busy ? "…" : "+1 day"}
            </button>
          )}
          <div className="mt-6">
            <PeriodSettingsPopover
              label={row.label}
              item={item}
              value={settings}
              sheets={sheets}
              sheetTitle={sheetTitle}
              disabled={row.opened}
              onChange={(s) => {
                setSettings(s);
                save.saveNow(s);
              }}
            />
          </div>
        </div>
      )}
      {value.locksAt && !readOnly && (
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-800">
          <span className="text-xs text-slate-500">After the grade locks:</span>
          {(
            [
              ["closed", "It closes"],
              ["practice", "Students can retake it for practice"],
            ] as const
          ).map(([v, l]) => (
            <label key={v} className="flex items-center gap-1.5">
              <input type="radio" name={`after-${row.id}`} checked={value.afterLock === v} onChange={() => change({ ...value, afterLock: v })} className="accent-brand-600" />
              {l}
            </label>
          ))}
        </div>
      )}
      <p className="text-xs text-slate-500" data-testid="row-results">
        Results: {settings.release === "after_close" ? "after it closes" : (RESULTS_RELEASE_LABELS.find(([v]) => v === settings.release)?.[1] ?? "").toLowerCase()}
        {row.released && " (released)"} · {settings.showAnswers ? "answers shown" : "answers not shown"}
        {settings.sheets.length > 0 && ` · sheets: ${settings.sheets.map(sheetTitle).join(", ")}`}
      </p>
      {row.opened && !readOnly && <p className="text-xs text-slate-500">It has opened: Opens, sheets and the calculator are fixed; Due and the grade lock can only move later. Each change is recorded.</p>}
      {note && <p className="text-xs text-slate-600">{note}</p>}
      {!readOnly && <ConfirmDates label={row.label} work={work} problem={problem} oneWay disabled={save.state === "saving"} onCancel={() => setNote(null)} />}
      <div className="flex flex-wrap items-center gap-1">{row.actions}</div>
    </li>
  );
}
