"use client";

import { useSearchParams } from "next/navigation";
import { createContext, useContext, useState } from "react";
import { askConfirm } from "@/app/ui/confirm";
import { DateTimeInput } from "@/app/ui/date-time-input";
import { primaryButtonClass, secondaryButtonClass, smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { CloseIcon, PopUp } from "@/app/ui/pop-up";
import { useToast } from "@/app/ui/toast";
import { firstNameOf } from "@/lib/class-overview";
import type { WorkKind } from "@/lib/unassign-actions";
import {
  EVERYONE,
  NO_STUDENTS,
  otherDatesProblem,
  ownDates,
  ownLock,
  sameGroup,
  shortNames,
  startedWords,
  students,
  tidyWho,
  whoGets,
  whoSentence,
  whoWords,
  type Kid,
  type OtherDates,
  type Started,
  type Who,
  type WhoData,
  type WhoPeriod,
} from "@/lib/who";
import { dropOtherDates, saveOtherDates, setWho, type WhoResult } from "@/lib/who-actions";

// "Who gets it" and "Different dates for some" (docs/some-students-design.md
// §6), the same for practice, assessments, labs, videos and hand-ins. While
// assigning, the choices wait in the planner (useWhoPlan); on work that's
// assigned, each is saved when its pop-up's button is pressed (AssignedWho).

const WhoContext = createContext<{ kind: WorkKind; title: string; data: WhoData } | null>(null);

/** The class's students and who gets this work now, from the page (lib/who-data.ts). */
export function WhoProvider({ kind, title, data, children }: { kind: WorkKind; title: string; data: WhoData; children: React.ReactNode }) {
  return <WhoContext.Provider value={{ kind, title, data }}>{children}</WhoContext.Provider>;
}

const linkClass = "min-h-8 text-sm font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800";
const NO_DATES = { opensAt: null, dueAt: null, locksAt: null };

// The pop-up ---------------------------------------------------------------------------

export type WhoAsk = { periodId: string; label: string } & ({ kind: "who"; who: Who } | { kind: "dates"; ids: string[]; taken: string[] });

export function WhoPopUp({ ask, period, busy = false, error = null, onSave, onClose }: { ask: WhoAsk; period: WhoPeriod; busy?: boolean; error?: string | null; onSave: (who: Who) => void; onClose: () => void }) {
  const dates = ask.kind === "dates";
  // Different dates: only the students who get it, and aren't in another row.
  const kids = dates ? period.students.filter((k) => !ask.taken.includes(k.id)) : period.students;
  const [mode, setMode] = useState<Who["mode"]>(dates ? "only" : ask.who.mode);
  const [ids, setIds] = useState<string[]>(dates ? ask.ids : ask.who.ids);
  const [follow, setFollow] = useState(dates || ask.who.mode !== "only" || ask.who.groupId !== null);
  const [find, setFind] = useState("");
  const [more, setMore] = useState(false);
  const here = new Set(kids.map((k) => k.id));
  const picks = period.picks.map((p) => ({ ...p, ids: p.ids.filter((id) => here.has(id)) })).filter((p) => p.ids.length > 0);
  const chosen = ids.filter((id) => here.has(id));
  const c = chosen.length;
  const group = !dates && mode === "only" ? sameGroup(chosen, picks) : null;
  const who: Who = { mode, ids: mode === "all" ? [] : chosen, groupId: group && follow ? group.groupId : null };
  const gets = whoGets(who, kids).length;
  const off = busy || (mode !== "all" && (c === 0 || gets === 0));
  const q = find.trim().toLowerCase();
  const shown = kids.filter((k) => !q || k.name.toLowerCase().includes(q));
  const toggle = (id: string) => setIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const first = picks.filter((p) => p.kind !== "group");
  const teams = picks.filter((p) => p.kind === "group");
  const chips = more || first.length === 0 ? [...first, ...teams] : first;
  const say = dates ? (c > 0 && c < period.students.length ? `Everyone else in ${ask.label} keeps the usual dates.` : "") : whoSentence(who, kids, ask.label);

  return (
    <PopUp
      title={dates ? `Who in ${ask.label} gets different dates?` : `Who in ${ask.label} gets it?`}
      onClose={onClose}
      testId="who-pop-up"
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={primaryButtonClass} disabled={off} aria-busy={busy} onClick={() => onSave(who)} data-testid="who-save">
            {busy ? "Saving…" : dates ? (c === 0 ? "Set dates" : `Set dates for ${students(c)}`) : mode === "all" ? "Give it to everyone" : c === 0 || gets === 0 ? "Give it to them" : `Give it to ${students(gets)}`}
          </button>
        </>
      }
    >
      <div className="text-sm">
        {!dates && (
          <div className="segments max-w-full flex-wrap" role="group" aria-label="Who gets it">
            <button type="button" className="segment" aria-pressed={mode === "all"} onClick={() => setMode("all")}>
              Everyone ({kids.length})
            </button>
            <button
              type="button"
              className="segment"
              aria-pressed={mode === "except"}
              onClick={() => {
                if (mode === "all") setIds([]);
                setMode("except");
              }}
            >
              Everyone except…
            </button>
            <button type="button" className="segment" aria-pressed={mode === "only"} onClick={() => setMode("only")}>
              Only some students
            </button>
          </div>
        )}
        {mode !== "all" && (
          <div className={dates ? "" : "mt-4"}>
            {chips.length > 0 && (
              <>
                <p className="font-semibold text-slate-900">Start from a group or a score</p>
                <div className="mt-2 mb-5 flex flex-wrap gap-2" data-testid="who-picks">
                  {chips.map((p) => {
                    const on = p.ids.every((id) => chosen.includes(id));
                    return (
                      <button
                        key={p.key}
                        type="button"
                        className="chip max-w-full"
                        aria-pressed={on}
                        onClick={() => setIds((cur) => (on ? cur.filter((id) => !p.ids.includes(id)) : [...new Set([...cur, ...p.ids])]))}
                      >
                        <span className="truncate">{p.label}</span> <span className="font-normal tabular-nums">{p.ids.length}</span>
                      </button>
                    );
                  })}
                  {!more && first.length > 0 && teams.length > 0 && (
                    <button type="button" className={linkClass} onClick={() => setMore(true)}>
                      Show tables and teams
                    </button>
                  )}
                </div>
              </>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-semibold text-slate-900">{mode === "except" ? "Check the students who don't get it." : dates ? "Check the students who need other dates." : "Check the students who get it."}</p>
              <input type="search" className="box-input w-52 px-3" aria-label="Find a student" placeholder="Find a student" value={find} onChange={(e) => setFind(e.target.value)} />
            </div>
            <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(9.75rem,1fr))] gap-x-3 rounded-lg border border-box px-3 py-2" role="group" aria-label={`Students in ${ask.label}`}>
              {shown.map((k) => (
                <label key={k.id} className={`flex min-h-9 items-center gap-2.5 max-sm:min-h-11 ${chosen.includes(k.id) ? "font-semibold" : ""}`}>
                  <input type="checkbox" checked={chosen.includes(k.id)} onChange={() => toggle(k.id)} />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{k.name}</span>
                </label>
              ))}
              {shown.length === 0 && <p className="col-span-full py-2 text-slate-600">{kids.length === 0 ? "Everyone here has different dates already." : "No student by that name."}</p>}
            </div>
            <div className="mt-2 flex min-h-8 items-center gap-4">
              <p className="font-semibold tabular-nums" role="status">
                {c} chosen
              </p>
              {c > 0 && (
                <button type="button" className={linkClass} onClick={() => setIds([])}>
                  Clear
                </button>
              )}
            </div>
            {group && (
              <label className="mt-2 flex items-start gap-3 rounded-lg border border-itemline bg-gray px-3 py-2.5" data-testid="who-follow">
                <input type="checkbox" className="mt-0.5" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
                <span>
                  <span className="block font-medium text-slate-900">Keep up with &ldquo;{group.label}&rdquo;</span>
                  <span className="block text-slate-600">Anyone you add to that group later gets this too, until it&rsquo;s due.</span>
                </span>
              </label>
            )}
          </div>
        )}
        <p className="mt-4 text-slate-900" aria-live="polite" data-testid="who-sentence">
          {say}
        </p>
        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-red-700">
            {error}
          </p>
        )}
      </div>
    </PopUp>
  );
}

// While assigning -------------------------------------------------------------------------

/** Who gets it in each period, and different dates for some, until the teacher presses Assign. */
export function useWhoPlan(kind: WorkKind) {
  const page = useContext(WhoContext);
  // ?for=<a list or group>: from "Give these 5 some work", so its students are chosen already.
  const from = useSearchParams().get("for");
  const start = Object.entries(page?.data.periods ?? {}).flatMap(([id, p]) => p.picks.filter((x) => x.groupId !== null && x.groupId === from).map((x) => ({ id, who: { mode: "only" as const, ids: x.ids, groupId: null } })))[0] ?? null;
  const [who, setWhoOf] = useState<Record<string, Who>>(() => (start ? { [start.id]: start.who } : {}));
  const [others, setOthersOf] = useState<Record<string, OtherDates[]>>({});
  const [ask, setAsk] = useState<(WhoAsk & { row: number | null }) | null>(null);
  const period = (id: string) => page?.data.periods[id] ?? NO_STUDENTS;
  const whoOf = (id: string) => who[id] ?? EVERYONE;
  const othersOf = (id: string) => others[id] ?? [];
  const getting = (id: string) => whoGets(whoOf(id), period(id).students);
  const setOthers = (id: string, next: OtherDates[]) => setOthersOf((cur) => ({ ...cur, [id]: next.filter((d) => d.ids.length > 0) }));
  return {
    kind,
    /** The class's students couldn't be read: no "Who gets it". */
    ready: page !== null,
    /** The period to start with, from ?for=. */
    start: start?.id ?? null,
    period,
    whoOf,
    othersOf,
    changeWho: (id: string, label: string) => setAsk({ kind: "who", periodId: id, label, who: whoOf(id), row: null }),
    /** `row`: which of its different dates; null: new ones. */
    changeDates: (id: string, label: string, row: number | null) => {
      const list = othersOf(id);
      const gets = new Set(getting(id).map((k) => k.id));
      const taken = [...period(id).students.filter((k) => !gets.has(k.id)).map((k) => k.id), ...list.filter((_, i) => i !== row).flatMap((d) => d.ids)];
      setAsk({ kind: "dates", periodId: id, label, ids: row === null ? [] : list[row].ids, taken, row });
    },
    setDates: (id: string, row: number, dates: Partial<OtherDates>) => setOthers(id, othersOf(id).map((d, i) => (i === row ? { ...d, ...dates } : d))),
    dropDates: (id: string, row: number) => setOthers(id, othersOf(id).filter((_, i) => i !== row)),
    /** What to send with this period. */
    payload: (id: string, usual: { opensAt: string | null; dueAt: string | null }) => ({ who: whoOf(id), others: othersOf(id).map((d) => ownDates(d, usual, kind)) }),
    /** Why the different dates in a period can't be used yet. */
    problem: (id: string, usual: { opensAt: string | null; dueAt: string | null }, now: number) => {
      for (const d of othersOf(id)) {
        const problem = otherDatesProblem(ownDates(d, usual, kind), usual, kind, now);
        if (problem) return `Different dates: ${problem}`;
      }
      return null;
    },
    /** How many students get it in these periods; null when everyone does. */
    count: (ids: string[]) => (ids.every((id) => whoOf(id).mode === "all") ? null : ids.reduce((n, id) => n + getting(id).length, 0)),
    popUp: ask && (
      <WhoPopUp
        key={`${ask.periodId}:${ask.kind}:${ask.row}`}
        ask={ask}
        period={period(ask.periodId)}
        onClose={() => setAsk(null)}
        onSave={(next) => {
          const id = ask.periodId;
          if (ask.kind === "who") {
            const tidy = tidyWho(next, period(id).students);
            const gets = new Set(whoGets(tidy, period(id).students).map((k) => k.id));
            setWhoOf((cur) => ({ ...cur, [id]: tidy }));
            setOthers(id, othersOf(id).map((d) => ({ ...d, ids: d.ids.filter((x) => gets.has(x)) })));
          } else if (ask.row === null) setOthers(id, [...othersOf(id), { ids: next.ids, ...NO_DATES }]);
          else setOthers(id, othersOf(id).map((d, i) => (i === ask.row ? { ...d, ids: next.ids } : d)));
          setAsk(null);
        }}
      />
    ),
  };
}
export type WhoPlan = ReturnType<typeof useWhoPlan>;

/** The "Who gets it" cell of one row of the dates table: a period, or each of the periods that share its dates. */
export function WhoCell({ plan, periods }: { plan: WhoPlan; periods: { id: string; label: string }[] }) {
  return (
    <div className="min-w-52 space-y-3">
      {periods.map((p) => {
        const { students: kids } = plan.period(p.id);
        const words = whoWords(plan.whoOf(p.id), kids);
        const gets = whoGets(plan.whoOf(p.id), kids).length;
        return (
          <div key={p.id} data-testid="who-cell" data-period={p.label}>
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0">
                {periods.length > 1 && <span className="block text-xs text-slate-600">{p.label}</span>}
                <span className="block font-semibold text-slate-900">{words.main}</span>
                <span className="block text-slate-600">{words.sub}</span>
              </p>
              {kids.length > 0 && (
                <button type="button" className={`${smallSecondaryButtonClass} shrink-0`} aria-label={`Change who gets it in ${p.label}`} onClick={() => plan.changeWho(p.id, p.label)}>
                  Change
                </button>
              )}
            </div>
            {gets > 1 && plan.othersOf(p.id).length === 0 && (
              <button type="button" className={`mt-1 ${linkClass}`} aria-label={`Different dates for some in ${p.label}`} onClick={() => plan.changeDates(p.id, p.label, null)}>
                + Different dates for some
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Who has dates of their own: the green line, their names, Change and ×. */
function DatesWho({ label, ids, kids, note, disabled, onChange, onDrop }: { label: string; ids: string[]; kids: Kid[]; note?: React.ReactNode; disabled?: boolean; onChange: () => void; onDrop: () => void }) {
  const names = kids.filter((k) => ids.includes(k.id)).map((k) => k.name);
  return (
    <div className="border-l-[3px] border-greenline pl-3">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0">
          <span className="block font-semibold text-slate-900">Different dates for {students(names.length)}</span>
          <span className="block text-slate-600">{shortNames(names)}</span>
        </p>
        <span className="flex shrink-0 items-center gap-1">
          <button type="button" className={smallSecondaryButtonClass} disabled={disabled} aria-label={`Change who has different dates in ${label}`} onClick={onChange}>
            Change
          </button>
          <button type="button" className="icon-button" disabled={disabled} aria-label={`Remove the different dates in ${label}`} onClick={onDrop}>
            <CloseIcon />
          </button>
        </span>
      </div>
      {note}
    </div>
  );
}

const ownLabel = (what: string, label: string, i: number) => `${what} for some in ${label}${i > 0 ? `, ${i + 1}` : ""}`;

/** Under a row of the dates table: one row for each set of different dates. `lock`: the table has a Grade locks column; `end`: cells after it. */
export function OtherDatesRows({ plan, periods, locks = true, end = 0 }: { plan: WhoPlan; periods: { id: string; label: string }[]; locks?: boolean; end?: number }) {
  return periods.flatMap((p) => {
    const rows = plan.othersOf(p.id);
    return rows.map((d, i) => (
      <tr key={`${p.id}:${i}`} className="align-top" data-testid="other-dates-row">
        <td className="py-3 pr-3 text-xs text-slate-600">{periods.length > 1 ? p.label : null}</td>
        <td className="py-3 pr-3">
          <DatesWho
            label={p.label}
            ids={d.ids}
            kids={plan.period(p.id).students}
            onChange={() => plan.changeDates(p.id, p.label, i)}
            onDrop={() => plan.dropDates(p.id, i)}
            note={
              i === rows.length - 1 && (
                <button type="button" className={linkClass} onClick={() => plan.changeDates(p.id, p.label, null)}>
                  + Other dates for more students
                </button>
              )
            }
          />
        </td>
        <td className="py-3 pr-3">
          <DateTimeInput label={ownLabel("Opens", p.label, i)} value={d.opensAt} onChange={(v) => plan.setDates(p.id, i, { opensAt: v })} placeholder="Same as everyone" />
        </td>
        <td className="py-3 pr-3">
          <DateTimeInput label={ownLabel("Due", p.label, i)} value={d.dueAt} onChange={(v) => plan.setDates(p.id, i, { dueAt: v })} placeholder={plan.kind === "test" ? "Required" : "Same as everyone"} />
        </td>
        {locks && (
          <td className="py-3 pr-3">
            <DateTimeInput label={ownLabel("Grade locks", p.label, i)} value={d.locksAt} onChange={(v) => plan.setDates(p.id, i, { locksAt: v })} placeholder={plan.kind === "test" ? "When it's due" : "Same as everyone"} />
          </td>
        )}
        {end > 0 && <td colSpan={end} />}
      </tr>
    ));
  });
}

/** For planners with one set of dates for every period: a table of its own, under them. */
export function WhoTable({ plan, periods }: { plan: WhoPlan; periods: { id: string; label: string }[] }) {
  if (!plan.ready || periods.length === 0) return null;
  return (
    <div className="table-box">
      <table className="site-table w-full min-w-[36rem] text-sm" data-testid="who-table">
        <thead>
          <tr>
            <th className="py-2 pr-3">Period</th>
            <th className="py-2 pr-3">Who gets it</th>
            <th className="py-2 pr-3">Opens</th>
            <th className="py-2">Due</th>
          </tr>
        </thead>
        <tbody>
          {periods.map((p) => (
            <WhoTableRows key={p.id} plan={plan} period={p} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WhoTableRows({ plan, period }: { plan: WhoPlan; period: { id: string; label: string } }) {
  return (
    <>
      <tr className="align-top">
        <th scope="row" className="py-3 pr-3 text-left font-semibold text-slate-900">
          {period.label}
        </th>
        <td className="py-3 pr-3">
          <WhoCell plan={plan} periods={[period]} />
        </td>
        <td colSpan={2} className="py-3 text-slate-600">
          The dates above
        </td>
      </tr>
      <OtherDatesRows plan={plan} periods={[period]} locks={false} />
    </>
  );
}

/** The line at the bottom of every planner. */
export function NeverSeeIt({ plan }: { plan: WhoPlan }) {
  return plan.ready ? <p className="text-sm text-slate-600">Students who aren&rsquo;t given it never see it.</p> : null;
}

// Work that's assigned ------------------------------------------------------------------------

/** Asks before taking work away from someone who has started, then sends it again with their yes. */
export async function withTakeAway(send: (take: boolean) => Promise<WhoResult>, title: string): Promise<WhoResult> {
  let r: WhoResult;
  try {
    r = await send(false);
    if (r.error || r.saved) return r;
    if (!(await askTakeAway(r.started ?? [], title))) return { saved: false };
    r = await send(true);
  } catch {
    return { error: "Couldn't reach STEMwise. Check your connection, then try again." };
  }
  return r;
}

function askTakeAway(started: Started[], title: string): Promise<boolean> {
  const one = started.length === 1 ? firstNameOf(started[0].name) : null;
  const them = one ?? students(started.length);
  return askConfirm({
    message: `Take it away from ${them}? ${one ? startedWords(started[0], title) : `They have already started ${title}: ${shortNames(started.map((s) => s.name))}.`}`,
    points: one
      ? [`It disappears from ${one}'s pages now.`, `It stops counting in ${one}'s grade.`, `${one}'s answers and any score are kept. Give it back and they're there again.`]
      : ["It disappears from their pages now.", "It stops counting in their grades.", "Their answers and any scores are kept. Give it back and they're there again."],
    action: `Take it away from ${them}`,
    danger: true,
  });
}

/** Who gets it in one assigned period, and different dates for some of them. */
export function AssignedWho({
  courseId,
  assignmentId,
  periodId,
  label,
  usual,
  disabled = false,
}: {
  courseId: string;
  assignmentId: string;
  periodId: string;
  label: string;
  /** The period's dates, as saved. */
  usual: { opensAt: string | null; dueAt: string | null };
  disabled?: boolean;
}) {
  const page = useContext(WhoContext);
  const toast = useToast();
  const [ask, setAsk] = useState<(WhoAsk & { dates: Omit<OtherDates, "ids"> | null }) | null>(null);
  const [adding, setAdding] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!page) return null;
  const { kind, title, data } = page;
  const period = data.periods[periodId] ?? NO_STUDENTS;
  const { who, dates: saved } = data.assigned[assignmentId] ?? { who: EVERYONE, dates: [] };
  // A time that's the same as everyone's is left empty: "Same as everyone".
  const same = (a: string | null, b: string | null) => a !== null && b !== null && Date.parse(a) === Date.parse(b);
  const dates = saved.map((d) => ({ ...d, opensAt: same(d.opensAt, usual.opensAt) ? null : d.opensAt }));
  const words = whoWords(who, period.students);
  const gets = whoGets(who, period.students);
  const others = period.students.filter((k) => !gets.includes(k)).map((k) => k.id);
  const taken = (except: OtherDates | null) => [...others, ...dates.filter((d) => d !== except).flatMap((d) => d.ids), ...(except ? (adding ?? []) : [])];

  async function saveWho(next: Who) {
    setBusy(true);
    setError(null);
    const r = await withTakeAway((take) => setWho(courseId, kind, assignmentId, tidyWho(next, period.students), take), title);
    setBusy(false);
    if (r.error) return setError(r.error);
    if (r.saved) setAsk(null);
  }
  async function saveNames(ids: string[], was: string[], row: Omit<OtherDates, "ids">) {
    setBusy(true);
    setError(null);
    const r = await saveOtherDates(courseId, kind, assignmentId, { ids, ...row }, was.filter((id) => !ids.includes(id))).catch(() => ({ error: "Couldn't reach STEMwise. Check your connection, then try again.", kept: 0 }));
    setBusy(false);
    if (r.error) return setError(r.error);
    if (r.kept) toast({ message: KEPT(r.kept) });
    setAsk(null);
  }

  return (
    <div className="space-y-3 text-sm" data-testid="assigned-who" data-period={label}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="min-w-0">
          <span className="text-slate-600">Who gets it: </span>
          <span className="font-semibold text-slate-900">{words.main}</span>
          <span className="text-slate-600"> · {words.sub}</span>
        </p>
        {!disabled && period.students.length > 0 && (
          <button
            type="button"
            className={smallSecondaryButtonClass}
            aria-label={`Change who gets it in ${label}`}
            onClick={() => {
              setError(null);
              setAsk({ kind: "who", periodId, label, who, dates: null });
            }}
          >
            Change
          </button>
        )}
        {!disabled && gets.length > 1 && adding === null && (
          <button
            type="button"
            className={linkClass}
            aria-label={`Different dates for some in ${label}`}
            onClick={() => {
              setError(null);
              setAsk({ kind: "dates", periodId, label, ids: [], taken: taken(null), dates: null });
            }}
          >
            + Different dates for some
          </button>
        )}
      </div>
      {dates.map((d) => (
        <AssignedDates
          key={JSON.stringify(d)}
          courseId={courseId}
          kind={kind}
          assignmentId={assignmentId}
          label={label}
          row={d}
          usual={usual}
          kids={period.students}
          disabled={disabled}
          onNames={() => {
            setError(null);
            setAsk({ kind: "dates", periodId, label, ids: d.ids, taken: taken(d), dates: { opensAt: d.opensAt, dueAt: d.dueAt, locksAt: d.locksAt } });
          }}
        />
      ))}
      {adding && (
        <AssignedDates
          key={`new:${adding.join()}`}
          isNew
          courseId={courseId}
          kind={kind}
          assignmentId={assignmentId}
          label={label}
          row={{ ids: adding, ...NO_DATES }}
          usual={usual}
          kids={period.students}
          onNames={() => setAsk({ kind: "dates", periodId, label, ids: adding, taken: taken(null), dates: null })}
          onDone={() => setAdding(null)}
        />
      )}
      {ask && (
        <WhoPopUp
          ask={ask}
          period={period}
          busy={busy}
          error={error}
          onClose={() => setAsk(null)}
          onSave={(next) => {
            if (ask.kind === "who") void saveWho(next);
            else if (ask.dates) void saveNames(next.ids, ask.ids, ask.dates);
            else {
              setAdding(next.ids);
              setAsk(null);
            }
          }}
        />
      )}
    </div>
  );
}

const KEPT = (n: number) => `${students(n)} ${n === 1 ? "keeps" : "keep"} a later due time: a practice's due time only moves later.`;

function AssignedDates({
  courseId,
  kind,
  assignmentId,
  label,
  row,
  usual,
  kids,
  isNew = false,
  disabled = false,
  onNames,
  onDone,
}: {
  courseId: string;
  kind: WorkKind;
  assignmentId: string;
  label: string;
  row: OtherDates;
  usual: { opensAt: string | null; dueAt: string | null };
  kids: Kid[];
  isNew?: boolean;
  disabled?: boolean;
  onNames: () => void;
  onDone?: () => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState(row);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = isNew || draft.opensAt !== row.opensAt || draft.dueAt !== row.dueAt || draft.locksAt !== row.locksAt;
  const own = ownDates(draft, usual, kind);
  const problem = at > 0 ? otherDatesProblem(own, usual, kind, at) : null;
  const type = (next: Partial<OtherDates>) => {
    setError(null);
    setAt(Date.now());
    setDraft((cur) => ({ ...cur, ...next }));
  };
  async function run(send: () => Promise<{ error?: string; kept?: number }>, done: () => void) {
    setBusy(true);
    setError(null);
    const r = await send().catch(() => ({ error: "Couldn't reach STEMwise. Check your connection, then try again.", kept: 0 }));
    setBusy(false);
    if (r.error) return setError(r.error);
    if (r.kept) toast({ message: KEPT(r.kept) });
    done();
  }
  const field = (what: string, key: "opensAt" | "dueAt" | "locksAt", placeholder: string) => (
    <div>
      <span className="block text-xs text-slate-600">{what}</span>
      <DateTimeInput label={`${what} for ${students(row.ids.length)} in ${label}`} value={draft[key]} disabled={disabled} onChange={(v) => type({ [key]: v })} placeholder={placeholder} />
    </div>
  );
  return (
    <div className="space-y-2" data-testid="assigned-dates">
      <DatesWho
        label={label}
        ids={row.ids}
        kids={kids}
        disabled={disabled || busy}
        onChange={onNames}
        onDrop={() => (isNew ? onDone?.() : void run(() => dropOtherDates(courseId, kind, assignmentId, row.ids), () => {}))}
      />
      <div className="flex flex-wrap items-start gap-3 pl-3">
        {field("Opens", "opensAt", "Same as everyone")}
        {field("Due", "dueAt", kind === "test" ? "Required" : "Same as everyone")}
        {ownLock(kind) && field("Grade locks", "locksAt", kind === "test" ? "When it's due" : "Same as everyone")}
        {changed && !disabled && (
          <div className="mt-6 flex gap-2">
            <button type="button" className={smallSecondaryButtonClass} disabled={busy} onClick={() => (isNew ? onDone?.() : setDraft(row))}>
              Cancel
            </button>
            <button
              type="button"
              className={smallPrimaryButtonClass}
              disabled={busy || at === 0 || problem !== null}
              aria-busy={busy}
              onClick={() => void run(() => saveOtherDates(courseId, kind, assignmentId, own), () => onDone?.())}
              data-testid="save-other-dates"
            >
              {busy ? "Saving…" : `Set dates for ${students(row.ids.length)}`}
            </button>
          </div>
        )}
      </div>
      {(problem || error) && (
        <p role={error ? "alert" : undefined} className="pl-3 text-xs text-red-700">
          {error ?? problem}
        </p>
      )}
    </div>
  );
}
