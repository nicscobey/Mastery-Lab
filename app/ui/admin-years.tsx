"use client";

import Link from "next/link";
import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { Card } from "@/app/ui/card";
import { askConfirm } from "@/app/ui/confirm";
import { primaryButtonClass, secondaryButtonClass, smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime, useInBrowser } from "@/app/ui/local-time";
import { Message } from "@/app/ui/message";
import { PopUp } from "@/app/ui/pop-up";
import { formatSchoolYear } from "@/lib/school-year";
import { closeSchoolYear, remindTeachers, reopenSchoolYear } from "@/lib/school-years-actions";
import { classCount, daysText, studentCount, termRows, timeline, wholeYear, type SchoolYear } from "@/lib/school-years";
import { leftText, savedText, type AdminClosing, type ClosingClass } from "@/lib/semester-close";
import { closeSemester, decideUpdate, reopenSemester } from "@/lib/semester-close-actions";
import { dayText, termName, type Term } from "@/lib/semesters";

// Admin › School years (docs/school-years-design.md §3): a year's semesters
// and closing them, next year, and the years that are over.

const day = (d: string) => dayText(d).replace(/, \d{4}$/, "");
const errorBox = (error: string | null) =>
  error && (
    <p role="alert" className="text-sm text-red-700">
      {error}
    </p>
  );

export function YearCard({ year: y, current, closing, ownDates }: { year: SchoolYear; current: string; closing: AdminClosing; ownDates: number }) {
  const ready = useInBrowser();
  const [open, setOpen] = useState<Term | "year" | null>(null);
  const [showing, setShowing] = useState<Term | null>(null);
  const rows = termRows(y, closing);
  const whole = wholeYear(y, current);
  const name = formatSchoolYear(y.year);
  return (
    <>
      <Card
        title={`${name}${y.year === current ? " · This year" : ""}`}
        action={
          <Link href={`/admin/years/dates?year=${y.year}`} className={smallSecondaryButtonClass}>
            {y.dates ? "Change dates" : "Set the dates"}
          </Link>
        }
      >
        <div data-testid={`year-${y.year}`} className="text-sm">
          {y.dates ? <Timeline year={y} /> : <p className="border-b border-slate-300 px-4 py-3">No dates yet, so each class has one grade for the whole year.</p>}
          <ul className="divide-y divide-slate-300">
            {rows.map((r) => (
              <li key={r.term} data-testid={`term-${r.term}`} className="px-4 py-2.5">
                <div className="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[8rem_1fr_auto]">
                  <h3 className="text-base font-bold text-navy">{r.name}</h3>
                  <div>
                    {r.days && <p>{r.days}</p>}
                    <p>
                      {r.warn && <b className="text-[#573a00]">{r.warn} </b>}
                      {r.says}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {closing.classes.some((c) => c.term === r.term && c.closedAt) && (
                      <button type="button" className={smallSecondaryButtonClass} aria-expanded={showing === r.term} onClick={() => setShowing(showing === r.term ? null : r.term)}>
                        {showing === r.term ? "Hide closed classes" : "Reopen…"}
                      </button>
                    )}
                    {r.canClose && (
                      <button type="button" className={smallPrimaryButtonClass} disabled={!ready} onClick={() => setOpen(r.term)}>
                        Close {r.name}
                      </button>
                    )}
                  </div>
                </div>
                {showing === r.term && <ClosedClasses term={r.term} year={y.year} classes={closing.classes.filter((c) => c.term === r.term && c.closedAt)} />}
              </li>
            ))}
            <li data-testid="whole-year" className="grid items-center gap-x-4 gap-y-1 px-4 py-2.5 sm:grid-cols-[8rem_1fr_auto]">
              <h3 className="text-base font-bold text-navy">Whole year</h3>
              <div>
                {y.dates && <p>{daysText({ from: y.dates.startsOn, to: y.dates.endsOn })}</p>}
                <p>{whole.says}</p>
              </div>
              {(whole.canClose || y.year < current) && (
                <button type="button" className={smallPrimaryButtonClass} disabled={!ready} onClick={() => setOpen("year")}>
                  Close {name}
                </button>
              )}
            </li>
          </ul>
          {ownDates > 0 && (
            <p className="border-t border-slate-300 px-4 py-2.5">
              {classCount(ownDates)} {ownDates === 1 ? "has its" : "have their"} own dates.{" "}
              <Link href={`/admin/years/dates?year=${y.year}#own-dates`} className="font-semibold text-navy underline">
                See {ownDates === 1 ? "it" : "them"}
              </Link>
            </p>
          )}
        </div>
      </Card>
      {open === "year" && <CloseYear year={y} onClose={() => setOpen(null)} onTerm={(t) => setOpen(t)} />}
      {open !== null && open !== "year" && <CloseTerm term={open} year={y} classes={closing.classes.filter((c) => c.term === open && !c.closedAt)} onClose={() => setOpen(null)} />}
    </>
  );
}

function Timeline({ year }: { year: SchoolYear }) {
  const { bars, today } = timeline(year.dates!);
  return (
    <div className="border-b border-slate-300 px-4 pt-4 pb-1 max-sm:hidden" aria-hidden="true">
      <div className="relative h-8">
        {bars.map((b) => (
          <div
            key={b.term}
            className={`absolute inset-y-0 flex items-center justify-center overflow-hidden rounded-md font-semibold ${b.over ? "bg-[#c9d0d8] text-ink" : "bg-navy text-white"}`}
            style={{ left: `${b.left}%`, width: `${b.width}%` }}
          >
            Semester {b.term}
          </div>
        ))}
        {today !== null && <div className="absolute -inset-y-1 w-1 -translate-x-1/2 bg-[#00853e] ring-2 ring-white" style={{ left: `${today}%` }} />}
      </div>
      <div className="relative mt-2 flex h-5 justify-between">
        <span>{day(year.dates!.startsOn)}</span>
        {today !== null && (
          <span className="absolute -translate-x-1/2 bg-white px-1 font-semibold" style={{ left: `clamp(8rem, ${today}%, calc(100% - 8rem))` }}>
            Today, {day(year.dates!.today)}
          </span>
        )}
        <span>{day(year.dates!.endsOn)}</span>
      </div>
    </div>
  );
}

/** Why a class can't close yet. */
const notReady = (c: ClosingClass) => {
  const left = leftText(c.toGrade, c.unshared);
  return left ? left[0].toUpperCase() + left.slice(1) : "All graded, not marked ready";
};

function CloseTerm({ term, year, classes, onClose }: { term: Term; year: SchoolYear; classes: ClosingClass[]; onClose: () => void }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [reminded, setReminded] = useState(false);
  const [all, setAll] = useState(false);
  const name = termName(term);
  const ready = classes.filter((c) => c.readyAt);
  const waiting = classes.filter((c) => !c.readyAt);
  const shown = all ? waiting : waiting.slice(0, 4);
  return (
    <PopUp
      title={`Close ${name}`}
      onClose={onClose}
      testId="close-term"
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={primaryButtonClass}
            disabled={busy || ready.length === 0}
            onClick={() =>
              start(async () => {
                const r = await closeSemester(null, term, year.year);
                if (r.error) setError(r.error);
                else onClose();
              })
            }
          >
            {busy ? "Closing…" : `Close ${classCount(ready.length)}`}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <Message kind={ready.length ? "good" : "warn"}>
          <p>
            <b>
              {ready.length} of {classCount(classes.length)} {ready.length === 1 ? "is" : "are"} ready.
            </b>{" "}
            {ready.length > 0 ? "Their teachers said their grades are done." : "Teachers say when their grades are done, on their Grades page."}
          </p>
        </Message>
        {waiting.length > 0 && (
          <section aria-label="Not ready">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-900">{waiting.length === 1 ? "1 class isn’t ready" : `${waiting.length} classes aren’t ready`}</h3>
              {reminded ? (
                <p role="status" className="font-semibold text-[#00572a]">
                  ✓ Reminded. It’s in their News.
                </p>
              ) : (
                <button
                  type="button"
                  className={smallSecondaryButtonClass}
                  disabled={busy}
                  onClick={() =>
                    start(async () => {
                      const r = await remindTeachers(term, year.year);
                      setError(r.error ?? null);
                      if (!r.error) setReminded(true);
                    })
                  }
                >
                  Remind {waiting.length === 1 ? "this teacher" : "these teachers"}
                </button>
              )}
            </div>
            <ul className="divide-y divide-slate-300 rounded-lg border border-slate-400">
              {shown.map((c) => (
                <li key={c.courseId} className="flex flex-wrap justify-between gap-x-4 px-3 py-2" data-testid="not-ready">
                  <span className="wrap-anywhere">
                    <b>{c.name}</b> · {c.teacher}
                  </span>
                  <span>{notReady(c)}</span>
                </li>
              ))}
              {waiting.length > shown.length && (
                <li className="px-3 py-2">
                  <button type="button" className="font-semibold text-navy underline" onClick={() => setAll(true)}>
                    Show {waiting.length - shown.length} more
                  </button>
                </li>
              )}
            </ul>
            <p className="mt-1.5">They stay open. You can close them later.</p>
          </section>
        )}
        {ready.length > 0 && (
          <section>
            <h3 className="font-semibold text-slate-900">What happens to the {classCount(ready.length)}</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>Every student’s {name} grade is saved and stops changing.</li>
              {term !== 2 && <li>Classes that go on after {name} carry on.</li>}
              <li>Teachers and students can still open everything.</li>
              <li>Nothing is deleted, and you can reopen it.</li>
            </ul>
          </section>
        )}
        {errorBox(error)}
      </div>
    </PopUp>
  );
}

function CloseYear({ year: y, onClose, onTerm }: { year: SchoolYear; onClose: () => void; onTerm: (t: Term) => void }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const name = formatSchoolYear(y.year);
  if (y.left.length > 0) {
    const classes = new Set(y.left.map((l) => l.courseId)).size;
    const first = y.left.find((l) => l.ended)?.term ?? y.left[0].term;
    return (
      <PopUp
        title={`Close ${name}`}
        onClose={onClose}
        testId="close-year"
        strip={
          <>
            <button type="button" className={secondaryButtonClass} onClick={onClose}>
              Cancel
            </button>
            {y.left.some((l) => l.ended) && (
              <button type="button" className={primaryButtonClass} onClick={() => onTerm(first)}>
                Go to {termName(first)}
              </button>
            )}
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <Message kind="warn">
            <p>
              <b>
                {classCount(classes)} {classes === 1 ? "isn’t" : "aren’t"} finished.
              </b>{" "}
              Close every semester first, so no student is left without a grade.
            </p>
          </Message>
          <ul className="max-h-72 divide-y divide-slate-300 overflow-y-auto rounded-lg border border-slate-400">
            {y.left.map((l) => (
              <li key={`${l.courseId}:${l.term}`} className="flex flex-wrap justify-between gap-x-4 px-3 py-2">
                <span className="wrap-anywhere">
                  <b>{l.name}</b> · {l.teacher}
                </span>
                <span>
                  {termName(l.term)}: {l.ready ? "ready to close" : l.ended ? "not ready" : "still going"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </PopUp>
    );
  }
  const list = (title: string, items: string[]) => (
    <section>
      <h3 className="font-bold text-navy">{title}</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </section>
  );
  return (
    <PopUp
      title={`Close ${name}`}
      onClose={onClose}
      testId="close-year"
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={primaryButtonClass}
            disabled={busy}
            onClick={() =>
              start(async () => {
                const r = await closeSchoolYear(y.year);
                if (r.error) setError(r.error);
                else onClose();
              })
            }
          >
            {busy ? "Closing…" : `Close ${name}`}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <Message kind="good">
          <p>
            <b>{y.dates ? `Every semester is closed for ${y.classes === 1 ? "its one class" : `all ${classCount(y.classes)}`}.` : `It has ${classCount(y.classes)}, with one grade for the whole year.`}</b>
            {y.dates && ` The last day was ${dayText(y.dates.endsOn)}.`}
          </p>
        </Message>
        {list("Teachers", [
          "Their classes move to “Past years” in My Classes. They can open everything and copy it into a new class.",
          "Scores and work can’t change. If one is wrong, they ask you.",
        ])}
        {list("Students", [
          "They can still open each class to see their work, notes and grades.",
          "They can’t hand in or retake anything. Tests show the score and notes, but not the questions, unless the teacher chose to show them.",
        ])}
        {list("Observers", ["They still see what their student sees."])}
        <p>Class codes stop working. Nothing is deleted, and you can reopen the year or one class at any time.</p>
        {errorBox(error)}
      </div>
    </PopUp>
  );
}

function ClosedClasses({ term, year, classes }: { term: Term; year: string; classes: ClosingClass[] }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const reopen = async (courseId: string | null, what: string) => {
    if (!(await askConfirm({ message: `Reopen ${termName(term)} for ${what}? ${courseId ? "Its teacher" : "Every teacher"} will need to mark their grades ready again.`, action: "Reopen" }))) return;
    start(async () => setError((await reopenSemester(courseId, term, year)).error ?? null));
  };
  return (
    <div className="mt-3 rounded-lg border border-slate-300" data-testid="closed-classes">
      {classes.length > 1 && (
        <div className="border-b border-slate-300 px-3 py-2">
          <button type="button" className={smallSecondaryButtonClass} disabled={busy} onClick={() => reopen(null, `all ${classCount(classes.length)}`)}>
            Reopen all {classes.length}
          </button>
        </div>
      )}
      <ul className="max-h-72 divide-y divide-slate-300 overflow-y-auto">
        {classes.map((c) => (
          <li key={c.courseId} className="flex items-center justify-between gap-4 px-3 py-1.5" data-testid="closed-class">
            <span className="wrap-anywhere">
              <b>{c.name}</b> · {c.teacher}
            </span>
            <button type="button" className={smallSecondaryButtonClass} disabled={busy} aria-label={`Reopen ${termName(term)} for ${c.name}`} onClick={() => reopen(c.courseId, c.name)}>
              Reopen
            </button>
          </li>
        ))}
      </ul>
      {error && <div className="px-3 py-2">{errorBox(error)}</div>}
    </div>
  );
}

/** Closed grades teachers ask to change: nothing shows without one. */
export function GradeRequests({ closing }: { closing: AdminClosing }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (closing.requests.length === 0) return null;
  const decide = (id: string, yes: boolean) => start(async () => setError((await decideUpdate(id, yes)).error ?? null));
  return (
    <Card title="Teachers ask to change a grade" count={<span className="font-semibold">{closing.requests.length}</span>}>
      <ul className="divide-y divide-slate-300 text-sm">
        {closing.requests.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5" data-testid="update-request">
            <div className="min-w-0 wrap-anywhere">
              <p>
                <b>{r.student}</b> · {r.className} · {r.teacher}
              </p>
              <p>
                {termName(r.term)}: from {savedText(r.before)} to <b>{savedText(r.now)}</b>
              </p>
              {r.reason && <p className="text-slate-700">“{r.reason}”</p>}
            </div>
            <div className="flex gap-2">
              <button type="button" className={smallPrimaryButtonClass} disabled={busy} onClick={() => decide(r.id, true)}>
                Change the grade
              </button>
              <button type="button" className={smallSecondaryButtonClass} disabled={busy} onClick={() => decide(r.id, false)}>
                Keep the closed one
              </button>
            </div>
          </li>
        ))}
      </ul>
      {error && <div className="px-4 py-2">{errorBox(error)}</div>}
    </Card>
  );
}

/** Next year, before it starts. `checking`: classes on its list that aren't made yet. */
export function NextYearCard({ year, found, checking }: { year: string; found: SchoolYear | null; checking: number }) {
  const name = formatSchoolYear(year);
  const started = found && (found.dates || found.classes > 0);
  return (
    <Card title={`${name} · Next year`}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm" data-testid="next-year">
        {!started ? (
          <p className="max-w-3xl">Not set up yet. It takes a few minutes, and teachers can start filling their classes as soon as you add them.</p>
        ) : (
          <div>
            {found.dates && <p>{daysText({ from: found.dates.startsOn, to: found.dates.endsOn })}</p>}
            <p>
              {found.classes === 0 ? "No classes yet." : `${classCount(found.classes)}, ${studentCount(found.students)}.`}
              {checking > 0 && <b> {classCount(checking)} to check before teachers see them.</b>}
            </p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {started && (
            <Link href={`/admin/years/dates?year=${year}`} className={smallSecondaryButtonClass}>
              Change dates
            </Link>
          )}
          {started ? (
            <Link href={`/admin/classes/new?year=${year}`} className={checking > 0 || found.classes === 0 ? smallPrimaryButtonClass : smallSecondaryButtonClass}>
              {checking > 0 ? `Check the ${classCount(checking)}` : "+ New classes"}
            </Link>
          ) : (
            <Link href="/admin/years/next" className={smallPrimaryButtonClass}>
              Set up {name}
            </Link>
          )}
        </div>
      </div>
    </Card>
  );
}

export function PastYears({ years }: { years: SchoolYear[] }) {
  const ready = useInBrowser();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (years.length === 0) return null;
  return (
    <Card title="Past years">
      <ul className="divide-y divide-slate-300 text-sm">
        {years.map((y) => (
          <li key={y.year} className="grid items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:grid-cols-[8rem_1fr_auto]" data-testid={`past-${y.year}`}>
            <h3 className="text-base font-bold text-navy">{formatSchoolYear(y.year)}</h3>
            <div>
              <p>
                {classCount(y.classes)}, {studentCount(y.students)}
              </p>
              <p>
                Closed <LocalTime value={y.closedAt!} dateOnly />
                {y.closedBy && ` by ${y.closedBy}`}
                {y.reopened && <b className="text-[#573a00]"> · A class is open again</b>}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href={`/admin/classes?year=${y.year}`} className={smallSecondaryButtonClass}>
                See its classes
              </Link>
              {y.reopened && (
                <button type="button" className={smallPrimaryButtonClass} disabled={!ready || busy} onClick={() => start(async () => setError((await closeSchoolYear(y.year)).error ?? null))}>
                  Close it again
                </button>
              )}
              <button
                type="button"
                className={smallSecondaryButtonClass}
                disabled={!ready || busy}
                onClick={async () => {
                  const name = formatSchoolYear(y.year);
                  if (await askConfirm({ message: `Reopen ${name}? Teachers can change its ${classCount(y.classes)} again, and the grades of semesters still closed stay saved. Class codes stay off.`, action: `Reopen ${name}` })) {
                    start(async () => setError((await reopenSchoolYear(y.year)).error ?? null));
                  }
                }}
              >
                Reopen
              </button>
            </div>
          </li>
        ))}
      </ul>
      {error && <div className="px-4 py-2">{errorBox(error)}</div>}
    </Card>
  );
}
