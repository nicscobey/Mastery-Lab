"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { CopyIntoButton, type IntoClass } from "@/app/ui/copy-into";
import { EditCourseForm, MergeForm } from "@/app/ui/course-forms";
import { inputClass, primaryButtonClass, smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime, useInBrowser } from "@/app/ui/local-time";
import { PopUp } from "@/app/ui/pop-up";
import type { TeacherCourse } from "@/lib/classes";
import { periodsSentence } from "@/lib/class-units";
import { askWho, classLine, groupClasses, matchesClass, type ClassYears } from "@/lib/my-classes";
import { classGradesPath, classPath, classUnitsPath, copyInPath, managePeriodsPath } from "@/lib/paths";
import { formatSchoolYear } from "@/lib/school-year";
import { dayText } from "@/lib/semesters";
import { classColorHex } from "@/lib/student-home";

// A teacher's My Classes (docs/school-years-design.md §5): this year on top
// (next year's above it once the school adds them), every year before below,
// and one box that finds a class from any year.

/** `children`: this year's classes that somebody else shares, which have cards of their own. */
export function MyClasses({ courses, years, isAdmin, canMake = false, children }: { courses: TeacherCourse[]; years: ClassYears; isAdmin: boolean; /** Their school lets teachers make classes. */ canMake?: boolean; children?: React.ReactNode }) {
  const id = useId();
  const ready = useInBrowser();
  const [typed, setTyped] = useState("");
  const searching = typed.trim() !== "";
  const found = searching ? courses.filter((c) => matchesClass(c, typed)) : courses;
  // A search finds a shared class like any other.
  const g = groupClasses(found.filter((c) => searching || !c.shared || c.closedAt || c.schoolYear < years.current), years);
  const all = groupClasses(courses, years);
  const anyPast = all.past.length > 0 || all.archived.length > 0;
  const into: IntoClass[] = [...all.ahead.flatMap((a) => a.classes), ...all.now, ...all.finished].filter((c) => c.shared?.whole !== false).map((c) => ({ id: c.id, name: c.name, schoolYear: c.schoolYear, empty: years.empty.includes(c.id) }));
  const row = (c: TeacherCourse, where: "ahead" | "now" | "finished" | "past") => <Row key={c.id} c={c} years={years} where={where} into={into.filter((x) => x.id !== c.id)} targets={courses.filter((o) => o.id !== c.id && !c.handedOver && !o.handedOver && !o.shared && !o.archived && !o.closedAt && o.schoolYear === c.schoolYear)} canCopy={anyPast || into.some((x) => x.id !== c.id && !x.empty)} />;
  return (
    <div className="space-y-4">
      {courses.length > 3 && (
        <div className="relative max-w-sm">
          <label htmlFor={`${id}-find`} className="sr-only">
            Find a class from any year
          </label>
          <input id={`${id}-find`} type="search" disabled={!ready} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Find a class from any year" className={inputClass.replace("mt-1 ", "")} />
        </div>
      )}
      {searching && found.length === 0 ? (
        <div className="empty-state px-5 py-6 text-sm" role="status">
          <p className="font-semibold text-slate-900">None of your classes match “{typed.trim()}”</p>
          <p className="mt-1">We looked in this year and every past year. Try part of the name, or a year such as {years.current.slice(0, 4)}.</p>
          <button type="button" className={`${smallSecondaryButtonClass} mt-3`} onClick={() => setTyped("")}>
            Show all my classes
          </button>
        </div>
      ) : (
        <>
          {g.ahead.map((y) => {
            const starts = years.years.find((d) => d.schoolYear === y.year)?.startsOn;
            return (
              <Panel key={y.year} title={`${formatSchoolYear(y.year)} · ${starts ? `Starts ${dayText(starts).replace(/, \d{4}$/, "")}` : "Next year"}`} note="Your school added these classes for you. Students can’t see what’s in them until you show it." testId="classes-ahead">
                {y.classes.map((c) => row(c, "ahead"))}
              </Panel>
            );
          })}
          {(g.now.length > 0 || g.finished.length > 0 || (!searching && !children)) && (
            <Panel title={`${formatSchoolYear(years.current)} · This year`} testId="classes-now">
              {g.now.length === 0 && g.finished.length === 0 && <li className="px-4 py-4">{courses.length === 0 ? "You don’t have any classes yet." : "You don’t have any classes this year yet."}</li>}
              {g.now.map((c) => row(c, "now"))}
              {g.finished.length > 0 && <SubHead>Finished this year</SubHead>}
              {g.finished.map((c) => row(c, "finished"))}
            </Panel>
          )}
          {!searching && children}
          {!searching && (
            <p className="text-sm" data-testid="ask-admin">
              {isAdmin ? (
                <>
                  Need another class?{" "}
                  <Link href="/admin/classes/new" className="font-semibold text-navy underline">
                    Make it in Admin
                  </Link>
                </>
              ) : canMake ? (
                <>
                  Need another class?{" "}
                  <Link href="/classes/new" className="font-semibold text-navy underline">
                    Make a new one
                  </Link>
                </>
              ) : (
                <>
                  Don’t see a class you teach? Only your school’s admin can make one and add you to it.{" "}
                  {askWho(years.admins) && (
                    <>
                      Ask <b>{askWho(years.admins)}</b>.
                    </>
                  )}
                </>
              )}
            </p>
          )}
          {g.past.length > 0 && (
            <Panel title="Past years" note={searching ? undefined : "Every class you’ve taught stays here, with its units, questions, student work and grades."} testId="classes-past">
              {g.past.flatMap((y) => [
                <SubHead key={y.year} aside={y.closedAt && <>Closed <LocalTime value={y.closedAt} dateOnly /></>}>
                  {formatSchoolYear(y.year)}
                </SubHead>,
                ...y.classes.map((c) => row(c, "past")),
              ])}
            </Panel>
          )}
          {g.archived.length > 0 && (
            <Panel title="Archived" note={searching ? undefined : "Classes you merged into another one, or put away."} testId="classes-archived">
              {g.archived.map((c) => row(c, "past"))}
            </Panel>
          )}
        </>
      )}
    </div>
  );
}

function Panel({ title, note, testId, children }: { title: string; note?: string; testId: string; children: React.ReactNode }) {
  return (
    <section className="panel overflow-clip" data-testid={testId}>
      <header className="bar px-4 py-2">
        <h2 className="text-lg font-bold">{title}</h2>
      </header>
      {note && <p className="border-b border-slate-300 px-4 py-2.5 text-sm">{note}</p>}
      <ul className="divide-y divide-slate-300 text-sm">{children}</ul>
    </section>
  );
}

function SubHead({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-4 bg-weekgray px-4 py-1.5">
      <h3 className="font-bold text-navy">{children}</h3>
      {aside && <span>{aside}</span>}
    </li>
  );
}

function Row({ c, years, where, into, targets, canCopy }: { c: TeacherCourse; years: ClassYears; where: "ahead" | "now" | "finished" | "past"; into: IntoClass[]; targets: TeacherCourse[]; canCopy: boolean }) {
  const past = where === "past";
  const empty = years.empty.includes(c.id);
  const open = c.periods.filter((p) => past || !p.archived);
  const home = past || empty ? classUnitsPath(c.id) : classPath(c.id);
  const small = smallSecondaryButtonClass;
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5" data-testid="course-card">
      <div className="flex min-w-0 items-center gap-3">
        {(where === "now" || where === "finished") && <span aria-hidden="true" className="size-3 shrink-0 rounded-full" style={{ backgroundColor: classColorHex(c.color) }} />}
        <div className="min-w-0">
          <Link href={home} className="text-base font-bold wrap-anywhere text-navy underline underline-offset-2">
            {c.name}
          </Link>
          <p>{classLine(c, years, where === "finished" ? "now" : where, periodsSentence(open.map((p) => p.label)))}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {past ? (
          <>
            <Link href={home} className={small} aria-label={`Open ${c.name}, ${formatSchoolYear(c.schoolYear)}`}>
              Open
            </Link>
            {!empty && c.shared?.whole !== false && <CopyIntoButton from={{ id: c.id, name: `${c.name}, ${formatSchoolYear(c.schoolYear)}` }} what={{ kind: "class" }} into={into} admins={years.admins} />}
          </>
        ) : empty && canCopy && c.shared?.whole !== false ? (
          <Link href={copyInPath(c.id)} className={smallPrimaryButtonClass} aria-label={`Copy a past class into ${c.name}`}>
            Copy in a past class
          </Link>
        ) : (
          <>
            <Link href={classUnitsPath(c.id)} className={small} aria-label={`${c.name} units`}>
              Units
            </Link>
            <Link href={classGradesPath(c.id)} className={small} aria-label={`${c.name} grades`}>
              Grades
            </Link>
          </>
        )}
        {!c.closedAt && !c.shared && <RowMenu c={c} targets={targets} />}
      </div>
    </li>
  );
}

/** Its name and color, its periods, and joining it with another class. */
function RowMenu({ c, targets }: { c: TeacherCourse; targets: TeacherCourse[] }) {
  const ready = useInBrowser();
  const [open, setOpen] = useState<"edit" | "merge" | null>(null);
  const pick = (what: "edit" | "merge") => (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.closest("details")!.open = false;
    setOpen(what);
  };
  return (
    <>
      <details className="relative">
        <summary className={`${smallSecondaryButtonClass} cursor-pointer list-none [&::-webkit-details-marker]:hidden`} aria-label={`More for ${c.name}`}>
          ⋯
        </summary>
        <div className="menu menu-sheet paper right-0" role="menu">
          <button type="button" role="menuitem" className="menu-item" disabled={!ready} onClick={pick("edit")}>
            Edit class
          </button>
          {!c.archived && (
            <Link role="menuitem" className="menu-item" href={managePeriodsPath(c.id)}>
              Manage periods
            </Link>
          )}
          {targets.length > 0 && !c.archived && (
            <button type="button" role="menuitem" className="menu-item" disabled={!ready} onClick={pick("merge")}>
              Merge with another class…
            </button>
          )}
        </div>
      </details>
      {open === "edit" && (
        <PopUp title={`Edit ${c.name}`} size="question" onClose={() => setOpen(null)} testId="edit-class" strip={<button type="button" className={primaryButtonClass} onClick={() => setOpen(null)}>Done</button>}>
          <EditCourseForm course={c} />
        </PopUp>
      )}
      {open === "merge" && (
        <PopUp title={`Merge ${c.name}`} size="question" onClose={() => setOpen(null)} testId="merge-class">
          <MergeForm course={c} targets={targets.map((t) => ({ id: t.id, name: t.name }))} onDone={() => setOpen(null)} />
        </PopUp>
      )}
    </>
  );
}
