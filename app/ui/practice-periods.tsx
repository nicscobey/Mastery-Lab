"use client";

import { reach } from "@/app/ui/reach";
import { CanvasDueNote } from "@/app/ui/canvas-due-note";
import { Caret } from "@/app/ui/caret";
import Link from "next/link";
import { Fragment, useId, useState } from "react";
import { MonthPicker } from "@/app/ui/assessment-periods";
import { DateTimeInput } from "@/app/ui/date-time-input";
import { GoToTab } from "@/app/ui/builder-shell";
import { inputClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { AssignedWho, NeverSeeIt, OtherDatesRows, useWhoPlan, WhoCell } from "@/app/ui/who";
import { useInBrowser } from "@/app/ui/local-time";
import { usePracticeCategory } from "@/app/ui/practice-shell";
import { ConfirmDates, useWorkDates } from "@/app/ui/confirm-dates";
import { SavedCheck } from "@/app/ui/save-status";
import { AssignButton, MissingDue, UnassignButton, useAssignedToast } from "@/app/ui/assign-button";
import { meetingFor, type Meeting } from "@/lib/assessment-actions";
import type { SchoolDays } from "@/lib/assessment-data";
import { dayText, meetingTimeText, type AfterLock, type DueRule } from "@/lib/assessment-page";
import { practicePeriodPath } from "@/lib/paths";
import {
  dueStatus,
  practiceAssignSummary,
  practiceDatesProblem,
  practiceGraded,
  PRACTICE_FILL_LABELS,
  progressBar,
  type PracticeFill,
} from "@/lib/practice-page";
import { assignPractice, practiceQuickFill, savePracticeLock } from "@/lib/practice-page-actions";
import type { PracticeRow } from "@/lib/practice-page-data";
import { dateLabel, todayIn } from "@/lib/school-calendar";

// The practice's Periods & dates tab (docs/one-page-builder-design.md §12.3,
// §5, §6): what stops assigning (with a button to fix it), then once
// assigned the Periods & progress table (due, the grade lock edited in
// place, a Proficient / Developing / Not started bar, Progress), then for the
// other periods: "Assign to" chips, "Same dates for every period", the
// practice quick fills from each period's own school calendar (Due next
// class, Due in 2 classes, Due on…), the dates table (Opens, Due, Grade
// locks; Due is required only when the practice is graded), after the grade
// locks, and "Assign to N periods". Times are typed in the browser's zone.

export type PeriodChoice = { id: string; label: string; linked: boolean; timeZone: string | null };

type Plan = {
  opensAt: string | null;
  dueAt: string | null;
  locksAt: string | null;
  dueDay: string | null;
  rule: DueRule | null;
  meeting: Meeting | null;
  note: string | null;
};
const EMPTY: Plan = { opensAt: null, dueAt: null, locksAt: null, dueDay: null, rule: null, meeting: null, note: null };

export function PracticePeriodsTab({
  courseId,
  reviewId,
  now,
  hasCategories,
  blockers,
  unassigned,
  assigned,
  schoolDays,
  hasCalendar,
  defaultAfterLock,
  canvasDue,
  archived,
  datesEditor,
}: {
  courseId: string;
  reviewId: string;
  /** Each assigned period's dates and settings, edited in place (rendered by the page). */
  datesEditor?: React.ReactNode;
  /** The server's clock when the page was made (ms). */
  now: number;
  hasCategories: boolean;
  blockers: string[];
  unassigned: PeriodChoice[];
  assigned: PracticeRow[];
  schoolDays: SchoolDays | null;
  hasCalendar: boolean;
  defaultAfterLock: AfterLock;
  /** When it was due in Canvas, if that's still to come. */
  canvasDue: string | null;
  archived: boolean;
}) {
  const inBrowser = useInBrowser();
  const { categoryId } = usePracticeCategory();
  const graded = practiceGraded(categoryId, hasCategories);
  if (!inBrowser) return <div className="h-64 panel" aria-busy="true" data-drawing="" />;
  return (
    <div className="space-y-6" data-testid="periods-tab">
      {blockers.length > 0 && !archived && (
        <div role="alert" className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="blockers">
          {blockers.slice(0, 3).map((b) => (
            <p key={b}>{b}</p>
          ))}
          {blockers.length > 3 && <p>…and {blockers.length - 3} more.</p>}
          <GoToTab tab="skills" className={secondaryButtonClass}>
            Go to Skills
          </GoToTab>
        </div>
      )}

      {assigned.length > 0 && <ProgressTable courseId={courseId} reviewId={reviewId} rows={assigned} now={now} archived={archived} />}
      {assigned.length > 0 && datesEditor && (
        <section id="period-dates" aria-labelledby="period-dates-h" className="scroll-mt-40 panel">
          <h2 id="period-dates-h" className="bar px-5 py-3 text-xl font-bold">
            Dates and settings by period
          </h2>
          {datesEditor}
        </section>
      )}

      {archived ? (
        <p className="text-sm text-slate-600">It&rsquo;s archived, so it can&rsquo;t be assigned to more periods.</p>
      ) : unassigned.length === 0 ? (
        assigned.length > 0 && <p className="text-sm text-slate-600" data-testid="all-assigned">It&rsquo;s assigned to every period in this class.</p>
      ) : (
        <AssignPlanner
          courseId={courseId}
          reviewId={reviewId}
          now={now}
          graded={graded}
          periods={unassigned}
          schoolDays={schoolDays}
          hasCalendar={hasCalendar}
          blocked={blockers.length > 0}
          canvasDue={canvasDue}
          more={assigned.length > 0}
          defaultAfterLock={defaultAfterLock}
        />
      )}
    </div>
  );
}

// After assigning (§6) -------------------------------------------------------------------

function ProgressTable({ courseId, reviewId, rows, now, archived }: { courseId: string; reviewId: string; rows: PracticeRow[]; now: number; archived: boolean }) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-h`} className="panel" data-testid="progress-table">
      <h2 id={`${id}-h`} className="bar px-5 py-3 text-xl font-bold">
        Periods &amp; progress
      </h2>
      <ul className="divide-y divide-slate-100">
        {rows.map((r) => {
          const bar = progressBar(r.counts);
          return (
            <li key={r.id} className="grid gap-3 px-5 py-4 md:grid-cols-[10rem_minmax(0,1fr)_auto] md:items-center" data-testid="progress-row">
              <div>
                <p className="font-semibold text-slate-900">{r.label}</p>
                <p className="text-xs text-slate-600" data-testid="due-status">
                  {r.archived ? "Archived" : dueStatus(r.dueAt, r.locksAt, now)}
                </p>
                <p className="text-xs text-slate-500">{r.graded ? "Graded" : "Not graded"}</p>
              </div>
              <div className="min-w-0">
                <div
                  className="flex h-2.5 overflow-hidden rounded-full border border-box bg-white"
                  role="img"
                  aria-label={bar.text}
                >
                  <span className="bg-emerald-600" style={{ width: `${bar.proficient}%` }} />
                  <span className="bg-amber-400" style={{ width: `${bar.developing}%` }} />
                </div>
                <p className="mt-1 text-xs text-slate-600" data-testid="progress-text">
                  {bar.text}
                </p>
                {!r.archived && r.graded && <LockEditor courseId={courseId} row={r} />}
                <div className="mt-2">
                  <AssignedWho courseId={courseId} assignmentId={r.id} periodId={r.periodId} label={r.label} usual={r} disabled={archived || r.archived} />
                </div>
              </div>
              <div className="flex flex-wrap gap-2 md:justify-end">
                <Link href={practicePeriodPath(courseId, reviewId, r.periodId)} className={secondaryButtonClass} data-testid="period-progress">
                  Progress
                </Link>
                {!archived && !r.archived && (
                  <a href="#period-dates" className={secondaryButtonClass}>
                    Edit dates
                  </a>
                )}
                {!archived && !r.archived && r.counts.proficient + r.counts.developing === 0 && (
                  <UnassignButton courseId={courseId} kind="practice" assignmentId={r.id} label={r.label} />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A period's Grade locks and what happens after it; a change waits for a click. */
function LockEditor({ courseId, row }: { courseId: string; row: PracticeRow }) {
  const id = useId();
  const work = useWorkDates({ locksAt: row.locksAt, afterLock: row.afterLock }, (d: { locksAt: string | null; afterLock: AfterLock }) =>
    savePracticeLock(courseId, row.id, d.locksAt, d.afterLock),
  );
  const { locksAt, afterLock } = work.dates;
  const problem = locksAt && row.dueAt && Date.parse(locksAt) < Date.parse(row.dueAt) ? "The grade can't lock before it's due." : null;
  return (
    <div className="mt-2 space-y-2" data-testid="lock-editor">
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
        <span className="font-medium">Grade locks</span>
        <DateTimeInput label={`Grade locks, ${row.label}`} value={locksAt} onChange={(v) => work.change({ locksAt: v, afterLock })} placeholder="Never" />
        <label htmlFor={`${id}-after`} className="sr-only">
          After the grade locks, {row.label}
        </label>
        <select
          id={`${id}-after`}
          value={afterLock}
          disabled={!locksAt}
          onChange={(e) => work.change({ locksAt, afterLock: e.target.value === "closed" ? "closed" : "practice" })}
          className={`${inputClass} mt-0 w-auto py-1 text-xs`}
        >
          <option value="practice">Then they can keep practicing</option>
          <option value="closed">Then it closes</option>
        </select>
        <SavedCheck state={work.state === "failed" ? "idle" : work.state} />
      </div>
      <ConfirmDates label={row.label} work={work} problem={problem} />
    </div>
  );
}

// Assigning (§5.1, §12.3) -----------------------------------------------------------------

function AssignPlanner({
  courseId,
  reviewId,
  now,
  graded,
  periods,
  schoolDays,
  hasCalendar,
  blocked,
  canvasDue,
  more,
  defaultAfterLock,
}: {
  courseId: string;
  reviewId: string;
  now: number;
  graded: boolean;
  periods: PeriodChoice[];
  schoolDays: SchoolDays | null;
  hasCalendar: boolean;
  blocked: boolean;
  canvasDue: string | null;
  more: boolean;
  defaultAfterLock: AfterLock;
}) {
  const id = useId();
  const assigned = useAssignedToast(courseId, "practice");
  // Nothing ticked in advance: the teacher picks who gets it.
  const who = useWhoPlan("practice");
  const [chosen, setChosen] = useState<string[]>(() => periods.flatMap((p) => (p.id === who.start ? [p.id] : [])));
  const [same, setSame] = useState(true);
  const [plans, setPlans] = useState<Record<string, Plan>>(() => Object.fromEntries(periods.map((p) => [p.id, { ...EMPTY, dueAt: canvasDue }])));
  const [afterLock, setAfterLock] = useState<AfterLock>(defaultAfterLock);
  const [fill, setFill] = useState<PracticeFill | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rows = periods.filter((p) => chosen.includes(p.id));
  const first = rows[0] ? plans[rows[0].id] : null;
  const assignRows = rows.map((p) => ({ label: p.label, opensAt: plans[p.id].opensAt, dueAt: plans[p.id].dueAt }));
  const anyLinked = (rows.length ? rows : periods).some((p) => p.linked);
  const zone = rows.find((p) => p.timeZone)?.timeZone ?? undefined;
  const problems = rows.map((p) => ({ p, problem: practiceDatesProblem(plans[p.id], now, graded) })).filter((x) => x.problem);
  const anyLock = rows.some((p) => plans[p.id].locksAt);
  const whoProblem = rows.map((p) => who.problem(p.id, plans[p.id], now)).find(Boolean) ?? null;

  const update = (ids: string[], change: (plan: Plan) => Plan) =>
    setPlans((cur) => ({ ...cur, ...Object.fromEntries(ids.map((pid) => [pid, change(cur[pid])])) }));

  async function runFill(kind: PracticeFill, day: string | null = null) {
    setBusy(kind);
    setError(null);
    const r = await practiceQuickFill(courseId, rows.map((p) => p.id), kind, day);
    setBusy(null);
    if (r.error || !r.rows) return setError(r.error ?? "Couldn't fill the dates.");
    setFill(kind);
    setPicking(false);
    setPlans((cur) => {
      const next = { ...cur };
      for (const x of r.rows!) {
        const keep = cur[x.periodId].locksAt && x.dueAt && Date.parse(cur[x.periodId].locksAt!) >= Date.parse(x.dueAt);
        next[x.periodId] = { ...cur[x.periodId], dueAt: x.dueAt, dueDay: x.dueDay, rule: x.rule, meeting: x.meeting, note: x.note, locksAt: keep ? cur[x.periodId].locksAt : null };
      }
      return next;
    });
    // Different dates per period (A/B days, a period that doesn't meet): one row each.
    if (new Set(r.rows.map((x) => x.dueAt ?? "")).size > 1 || r.rows.some((x) => x.note)) setSame(false);
  }

  // A time typed by hand: that row is "Set by hand" (never moved by the calendar).
  const typed = (ids: string[], field: "opensAt" | "dueAt" | "locksAt", value: string | null) => {
    if (field === "dueAt") setFill(null);
    update(ids, (plan) => ({
      ...plan,
      [field]: value,
      ...(field === "dueAt" ? { rule: plan.rule ? ("exact" as const) : null, dueDay: null, note: null, meeting: null } : {}),
    }));
    if (field === "dueAt" && value) {
      for (const pid of ids) {
        const p = periods.find((x) => x.id === pid);
        if (!p?.linked || !p.timeZone) continue;
        const day = todayIn(p.timeZone, new Date(value));
        void meetingFor(courseId, pid, day).then((r) => {
          if (r.meeting === undefined) return;
          const on = r.meeting && r.meeting.meetsOn === day;
          update([pid], (plan) => (plan.dueAt !== value ? plan : { ...plan, meeting: on ? r.meeting! : null, note: on ? null : `No class ${dateLabel(day)}.` }));
        });
      }
    }
  };

  async function assign() {
    setBusy("assign");
    setError(null);
    const r = await reach(assignPractice(
      courseId,
      reviewId,
      graded,
      rows.map((p) => {
        const plan = plans[p.id];
        return { periodId: p.id, opensAt: plan.opensAt, dueAt: plan.dueAt, locksAt: plan.locksAt, afterLock, dueDay: plan.dueDay, rule: plan.rule, ...who.payload(p.id, plan) };
      }),
    ));
    setBusy(null);
    if (r.error) return setError(r.error);
    assigned(r.message ?? "Assigned.", r.assignedIds ?? []);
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

  const row = (label: string, plan: Plan, ids: string[], details: { label: string | null; plan: Plan; zone: string | null }[]) => (
    <Fragment key={ids.join()}>
      <tr className="align-top" data-testid="plan-row">
        <th scope="row" className="py-3 pr-3 text-left font-normal">
          <span className="font-semibold whitespace-nowrap text-slate-900">{label}</span>
          <ul className="mt-1 space-y-0.5 text-xs">
            {details.map((d, i) => (
              <SchoolTime key={i} label={d.label} plan={d.plan} zone={d.zone} />
            ))}
          </ul>
        </th>
        {who.ready && (
          <td className="py-3 pr-3">
            <WhoCell plan={who} periods={rows.filter((p) => ids.includes(p.id))} />
          </td>
        )}
        <td className="py-3 pr-3">
          <DateTimeInput label={`Opens, ${label}`} value={plan.opensAt} onChange={(v) => typed(ids, "opensAt", v)} placeholder="When you assign" />
        </td>
        <td className="py-3 pr-3">
          <DateTimeInput label={`Due, ${label}`} value={plan.dueAt} onChange={(v) => typed(ids, "dueAt", v)} placeholder={graded ? "Required" : "No due time"} testId="due-input" />
        </td>
        <td className="py-3">
          <DateTimeInput label={`Grade locks, ${label}`} value={plan.locksAt} onChange={(v) => typed(ids, "locksAt", v)} placeholder="Never" />
        </td>
      </tr>
      <OtherDatesRows plan={who} periods={rows.filter((p) => ids.includes(p.id))} />
    </Fragment>
  );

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
          <p className="text-xs text-slate-500">Due at the start of class, from each period&rsquo;s own school calendar and bell times, so A-day and B-day periods get their own dates.</p>
          <div className="mt-2 flex flex-wrap gap-2" data-testid="quick-fill">
            {(["next_class", "in_2_classes"] as const).map((k) => (
              <button key={k} type="button" className={secondaryButtonClass} disabled={busy !== null || rows.length === 0} onClick={() => void runFill(k)}>
                {busy === k ? "Filling…" : PRACTICE_FILL_LABELS[k]}
              </button>
            ))}
            <button
              type="button"
              className={secondaryButtonClass}
              aria-expanded={picking}
              disabled={busy !== null || rows.length === 0 || !schoolDays}
              onClick={() => setPicking((v) => !v)}
            >
              {PRACTICE_FILL_LABELS.on_day} <Caret open={picking} />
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
                <th className="py-2 pr-3">Due {!graded && <span className="font-normal">(optional)</span>}</th>
                <th className="py-2">Grade locks <span className="font-normal">(optional)</span></th>
              </tr>
            </thead>
            <tbody>
              {same && first
                ? row(
                    rows.length === 1 ? rows[0].label : `All ${rows.length} periods`,
                    first,
                    rows.map((p) => p.id),
                    rows.map((p) => ({ label: rows.length > 1 ? p.label : null, plan: plans[p.id], zone: p.timeZone })),
                  )
                : rows.map((p) => row(p.label, plans[p.id], [p.id], [{ label: null, plan: plans[p.id], zone: p.timeZone }]))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-slate-500" data-testid="graded-note">
        {graded
          ? "Graded: Due is required. The grade is the best score each student reaches by Due."
          : "Not graded: Due is optional, a guide for students."}
      </p>

      <fieldset disabled={!anyLock}>
        <legend className="text-sm font-medium text-slate-700">After the grade locks</legend>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-slate-800">
          <label className="flex items-center gap-2">
            <input type="radio" name={`${id}-after`} checked={afterLock === "practice"} onChange={() => setAfterLock("practice")} className="accent-brand-600" />
            Students can keep practicing (grade stays the same)
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name={`${id}-after`} checked={afterLock === "closed"} onChange={() => setAfterLock("closed")} className="accent-brand-600" />
            It closes
          </label>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {anyLock ? "Until the grade locks, late practice counts under your class's late policy." : "No grade lock: late practice keeps counting under your class's late policy."}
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
          {practiceAssignSummary(rows.map((p) => ({ label: p.label, dueAt: plans[p.id].dueAt })), fill, zone)}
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
            where={{ courseId, kind: "practice", itemId: reviewId }}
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

/** "Day A · Thu, Dec 10 · 8:05–9:00 AM", or a note. */
function SchoolTime({ label, plan, zone }: { label: string | null; plan: Plan; zone: string | null }) {
  const m = plan.meeting;
  if (!m && !plan.note && plan.rule !== "exact") return null;
  return (
    <li data-testid="school-time">
      {label && <span className="font-medium text-slate-700">{label}: </span>}
      {m && zone && <span className="text-slate-600">{[m.dayTitle, dayText(m.startsAt, zone), meetingTimeText(m.startsAt, m.endsAt, zone)].filter(Boolean).join(" · ")}</span>}
      {plan.rule === "exact" && !m && <span className="text-slate-500">Set by hand</span>}
      {m?.provisional && <span className="block text-amber-700">Bell times for this kind of day aren&rsquo;t set yet: using its usual day&rsquo;s.</span>}
      {plan.note && (
        <span className="block text-amber-700" data-testid="fill-note">
          {plan.note}
        </span>
      )}
    </li>
  );
}
