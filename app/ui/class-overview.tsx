import { SubmitWord } from "@/app/ui/submit-by";
import type { SubmitBy } from "@/lib/submit-by";
import { periodsPhrase } from "@/lib/class-staff";
import Link from "next/link";
import { Card } from "@/app/ui/card";
import { FullScreenNote, StartIfAble } from "@/app/ui/full-screen-need";
import { ClockTime, DateTile, NoDateTile, OpensText } from "@/app/ui/key-date";
import { rowLink } from "@/app/ui/home/panels";
import { KindIcon } from "@/app/ui/kind-tag";
import { LocalTime } from "@/app/ui/local-time";
import { RichContent } from "@/app/ui/rich-content";
import { assignmentAction, workLine } from "@/app/ui/student-work";
import {
  behindThenNext,
  openUnitLabel,
  unitDays,
  whose,
  type ClassOverview,
  type Contact,
  type FamilyClassOverview,
  type FamilyWork,
  type KeyDate,
  type Objective,
  type OtherTeacher,
  type OverviewUnit,
  type StudyItem,
} from "@/lib/class-overview";
import { classSyllabusPath, classWorkPath, familyReadPath, familySyllabusPath, pickTeamPath, studentNotesPath, studentResourcePath, studentTestPath } from "@/lib/paths";
import type { MyGroup } from "@/lib/my-groups";
import { nameList } from "@/lib/who";
import { SKILL_STATE_WORDS, skillsWord } from "@/lib/student-pages";
import type { StudentAssignment, StudentCourse } from "@/lib/student-pages-data";
import { statusWord } from "@/lib/student-unit-page";
import { siteName, unitFilePath } from "@/lib/unit-links";
import { isLesson, shownKind } from "@/lib/lessons/kind";

// The class's Overview page (docs/class-overview-design.md): the first page a
// student opens in a class, and the same page read-only for their parent. The
// teacher's tab (app/ui/class-overview-teacher.tsx) shows the same panels.

const linkClass = "font-semibold text-brand-700 underline underline-offset-2";
const empty = "px-5 py-4 text-sm text-slate-600";

/**
 * Two columns on a computer. On a phone they become one list, and `order`
 * puts the panels where each reader needs them first.
 */
export function OverviewColumns({ main, side }: { main: React.ReactNode; side: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]" data-testid="class-overview">
      <div className="contents lg:block lg:space-y-4">{main}</div>
      <div className="contents lg:block lg:space-y-4">{side}</div>
    </div>
  );
}

export function StudentOverview({ course, overview, groups }: { course: StudentCourse; overview: ClassOverview; /** Their groups in this class. */ groups: MyGroup[] }) {
  const { unit } = overview;
  const inUnit = unit ? course.assignments.filter((a) => a.unitId === unit.id) : [];
  const next = behindThenNext(
    // A quiz that hasn't opened is in Key dates. An attempt that opens later isn't something to do yet.
    course.assignments.filter((a) => a.test?.status !== "upcoming" && !a.test?.toTake?.opensAt),
    { behind: 3, next: 3 },
  );
  // A quiz or test has a page from the day it's assigned, which says when it opens. A lab has one
  // once it's open to them; before that its page would only say to ask the teacher.
  const pageOf = (d: KeyDate) => {
    if (d.kind === "quiz" || d.kind === "test") return studentTestPath(d.id);
    const lab = d.kind === "lab" ? course.assignments.find((a) => a.kind === "lab" && a.id === d.id) : undefined;
    return lab && assignmentAction(lab).page;
  };
  const byWeek = course.canSwitchUnitView === true || course.unitView === "week";
  return (
    <OverviewColumns
      main={
        <>
          {unit ? (
            <UnitCard unit={unit}>
              <Link href={classWorkPath(course.id, { unit: unit.id })} className="btn btn-main">
                {openUnitLabel(unit.title)}
              </Link>
              <Standing done={inUnit.filter((a) => a.state === "done").length} of={inUnit.length} objectives={overview.objectives} />
            </UnitCard>
          ) : (
            <NoUnit>
              <Link href={classWorkPath(course.id)} className="btn btn-main">
                See all your work
              </Link>
            </NoUnit>
          )}
          <KeyDates dates={overview.dates} inUnit={unit !== null} hrefOf={pageOf}>
            {unit && byWeek && (
              <p className="border-t border-slate-200 px-5 py-2.5 text-sm">
                <Link href={classWorkPath(course.id, { unit: unit.id, view: "week" })} className={linkClass}>
                  See the day-by-day schedule
                </Link>
              </p>
            )}
          </KeyDates>
          <section className="panel overflow-hidden" aria-labelledby="up-next-title" data-testid="up-next">
            <h2 id="up-next-title" className="bar px-4 py-2 text-lg font-bold">
              Up next
            </h2>
            {next.length === 0 ? (
              <p className={empty}>Nothing due right now.</p>
            ) : (
              <ul className="divide-y divide-slate-200">
                {next.map((a) => (
                  <NextRow key={`${a.kind}:${a.id}`} a={a} />
                ))}
              </ul>
            )}
          </section>
          {unit && <Objectives objectives={overview.objectives} description="By the end of this unit, you can:" />}
          {unit && overview.study.length > 0 && (
            <Study
              items={overview.study}
              description="Practice as many times as you like. It doesn’t count toward your grade."
              hrefOf={(i) => (i.kind === "practice" ? `/assignments/${i.id}` : i.kind === "resource" ? studentResourcePath(i.id) : i.kind === "notes" ? studentNotesPath(i.id) : unitFilePath(i.id))}
            />
          )}
        </>
      }
      side={
        <>
          {groups.length > 0 && <MyGroups groups={groups} />}
          <TeacherCard contact={overview.contact} others={overview.others} title={overview.others.length > 0 ? "Your teachers" : "Your teacher"} />
          <Resources
            syllabusHref={overview.hasSyllabus ? classSyllabusPath(course.id) : null}
            items={overview.pinned.map((r) => ({ title: r.title, href: studentResourcePath(r.id) }))}
          />
        </>
      }
    />
  );
}

/** The groups they're in, and teams to pick (docs/some-students-design.md §4). */
function MyGroups({ groups }: { groups: MyGroup[] }) {
  return (
    <section className="panel overflow-hidden" aria-labelledby="my-groups" data-testid="my-groups">
      <h2 id="my-groups" className="bar px-4 py-2 text-lg font-bold">
        {groups.length === 1 ? "Your group" : "Your groups"}
      </h2>
      <ul className="divide-y divide-slate-200 text-sm">
        {groups.map((g) => (
          <li key={g.setId} className="space-y-1 px-4 py-3">
            <p className="font-semibold">{g.group ?? g.name}</p>
            {g.group && <p className="text-slate-700">{g.others.length > 0 ? `With ${nameList(g.others)}` : "Just you so far"}</p>}
            {g.picking && g.pickUntil && (
              <>
                <p className="text-slate-700">
                  {g.group ? "You can switch until" : "Pick your team by"} <LocalTime value={g.pickUntil} weekday />.
                </p>
                <Link href={pickTeamPath(g.courseId, g.setId)} className={g.group ? linkClass : "btn btn-main mt-1"}>
                  {g.group ? "See the teams" : "Pick your team"}
                </Link>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function FamilyOverview({ studentId, courseId, overview }: { studentId: string; courseId: string; overview: FamilyClassOverview }) {
  const { unit } = overview;
  const kid = whose(overview.student);
  const inUnit = unit ? overview.work.filter((w) => w.unitId === unit.id) : [];
  const work = behindThenNext(
    overview.work.filter((w) => !w.upcoming),
    { next: 4 },
  );
  return (
    <OverviewColumns
      main={
        <>
          {unit ? (
            <UnitCard unit={unit}>
              <Standing done={inUnit.filter((w) => w.state === "done").length} of={inUnit.length} objectives={overview.objectives} />
            </UnitCard>
          ) : (
            <NoUnit />
          )}
          <div className="order-2 lg:order-none">
            <KeyDates dates={overview.dates} inUnit={unit !== null} />
          </div>
          <div className="order-2 lg:order-none" data-testid="family-work">
            <Card title={`${kid} work`} description="Missing work first, then what’s due next.">
              {work.length === 0 ? (
                <p className={empty}>Nothing is missing or due right now.</p>
              ) : (
                <ul className="divide-y divide-slate-200">
                  {work.map((w) => (
                    <WorkRow key={`${w.kind}:${w.id}`} w={w} />
                  ))}
                </ul>
              )}
            </Card>
          </div>
          {unit && (
            <div className="order-3 lg:order-none">
              <Objectives
                objectives={overview.objectives}
                description={`What ${kid.slice(0, -2)} is learning in this unit. Proficient means they’ve shown it reliably; Developing means they’re still working on it.`}
              />
            </div>
          )}
          {unit && overview.study.length > 0 && (
            <div className="order-3 lg:order-none">
              <Study
                items={overview.study}
                description="Optional practice to repeat as often as needed. It doesn’t count toward the grade."
                hrefOf={(i) => (i.kind === "practice" ? null : familyReadPath(studentId, courseId, i.kind === "file" || i.kind === "notes" ? i.kind : "resource", i.id))}
              />
            </div>
          )}
        </>
      }
      side={
        <>
          <div className="order-1 lg:order-none">
            <TeacherCard contact={overview.contact} others={overview.others} title={`${kid} ${overview.others.length > 0 ? "teachers" : "teacher"}`} />
          </div>
          <div className="order-4 empty:hidden lg:order-none">
            <Resources
              syllabusHref={overview.hasSyllabus ? familySyllabusPath(studentId, courseId) : null}
              items={overview.pinned.map((r) => ({ title: r.title, href: familyReadPath(studentId, courseId, "resource", r.id) }))}
            />
          </div>
        </>
      }
    />
  );
}

/* ---- The current unit ---- */

export function UnitCard({ unit, description, children }: { unit: OverviewUnit; description?: React.ReactNode; children?: React.ReactNode }) {
  const days = unitDays(unit);
  return (
    <section className="unit-open panel overflow-hidden" aria-labelledby="current-unit" data-testid="current-unit">
      <div className="unit-bar flex flex-wrap items-center gap-x-3.5 gap-y-1 px-4 py-2">
        <h2 id="current-unit" className="unit-name min-w-0 text-lg font-bold [overflow-wrap:anywhere]">
          {unit.title}
        </h2>
        <span className="unit-current px-2 text-xs font-semibold">Current</span>
        {days && <span className="text-sm sm:ml-auto">{days}</span>}
      </div>
      {description ?? (unit.overviewHtml && <RichContent html={unit.overviewHtml} level="full" className="px-5 pt-4 text-sm text-slate-800" testId="unit-overview" />)}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 text-sm empty:hidden">{children}</div>
    </section>
  );
}

function Standing({ done, of, objectives }: { done: number; of: number; objectives: Objective[] }) {
  const proficient = objectives.filter((o) => o.status === "proficient").length;
  if (of === 0 && objectives.length === 0) return null;
  return (
    <span className="text-slate-700" data-testid="unit-standing">
      {of > 0 && (
        <>
          <strong>
            {done} of {of}
          </strong>{" "}
          done
        </>
      )}
      {of > 0 && objectives.length > 0 && " · "}
      {objectives.length > 0 && (
        <>
          Proficient in{" "}
          <strong>
            {proficient} of {objectives.length}
          </strong>{" "}
          {skillsWord(objectives.length)}
        </>
      )}
    </span>
  );
}

function NoUnit({ children }: { children?: React.ReactNode }) {
  return (
    <Card title="Current unit">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 text-sm text-slate-600" data-testid="no-current-unit">
        <p>The class isn&rsquo;t in a unit right now.</p>
        {children}
      </div>
    </Card>
  );
}

/* ---- Dates and work ---- */

const DATE_WORD: Record<KeyDate["kind"] | "lesson", string> = { lesson: "Lesson", quiz: "Quiz", test: "Test", lab: "Lab", added: "Class date" };

/** `hrefOf`: each one's own page. Observers have none: they can't open a student's quiz or lab. */
function KeyDates({ dates, inUnit, hrefOf, children }: { dates: KeyDate[]; inUnit: boolean; hrefOf?: (d: KeyDate) => string | undefined; children?: React.ReactNode }) {
  return (
    <Card title="Key dates">
      {dates.length === 0 ? (
        <p className={empty}>{inUnit ? "No quizzes, tests, lessons or labs still to come in this unit." : "No quizzes, tests, lessons or labs coming up."}</p>
      ) : (
        <ul className="divide-y divide-slate-200" data-testid="key-dates">
          {dates.map((d) => (
            <DateRow key={`${d.kind}:${d.id}`} tile={<DateTile at={d.at} on={d.on} strong={d.kind === "quiz" || d.kind === "test"} />} title={d.title} href={hrefOf?.(d)} kind={shownKind(d)} word={DATE_WORD[shownKind(d)]} submitBy={d.submitBy}>
              {d.excused ? "Excused" : d.kind === "added" ? d.note : <DateDetail d={d} />}
            </DateRow>
          ))}
        </ul>
      )}
      {children}
    </Card>
  );
}

function DateDetail({ d }: { d: KeyDate }) {
  if (d.kind === "lab") {
    return (
      <>
        Due <ClockTime at={d.at!} />
      </>
    );
  }
  return (
    <>
      <OpensText at={d.at!} endsAt={d.endsAt} />
      {d.minutes !== null && `, ${d.minutes} minutes`}
    </>
  );
}

/** A date tile, what it is, and one line about it. */
export function DateRow({
  tile,
  title,
  href,
  kind,
  word,
  state,
  behind = false,
  submitBy,
  action,
  children,
}: {
  tile: React.ReactNode;
  title: string;
  href?: string;
  kind: "quiz" | "test" | "lab" | "lesson" | "added" | StudentAssignment["kind"];
  word: string;
  state?: React.ReactNode;
  behind?: boolean;
  submitBy?: SubmitBy | null;
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 px-5 py-2.5 sm:flex-nowrap sm:gap-4" data-testid="date-row">
      {tile}
      <div className="min-w-0 flex-1 basis-44 text-sm sm:basis-0">
        <p className="font-semibold text-slate-900 [overflow-wrap:anywhere]">
          {href ? (
            // Its finger room reaches past the words: 44px tall on one line.
            <Link href={href} className={`relative inline-block after:absolute after:-inset-x-2 after:-inset-y-3 ${rowLink}`}>
              {title}
            </Link>
          ) : (
            title
          )}
        </p>
        <p className="mt-0.5 text-slate-600">
          {kind !== "added" && (
            <span className="mr-1.5 inline-block align-[-3px]">
              <KindIcon kind={kind === "quiz" ? "test" : kind} className="size-4" />
            </span>
          )}
          {word}
          {children && <> · {children}</>}
        </p>
        {state && (
          <p className={`mt-0.5 ${behind ? "font-semibold text-amber-800" : "text-slate-700"}`} data-testid="row-state">
            {state}
          </p>
        )}
      </div>
      {submitBy && <SubmitWord by={submitBy} whole className="w-44 shrink-0 text-sm text-slate-900 max-sm:ml-[4.375rem] max-sm:w-full" />}
      {action && <span className="contents sm:flex sm:min-w-28 sm:justify-end">{action}</span>}
    </li>
  );
}

const WORK_WORD: Record<StudentAssignment["kind"] | "lesson", string> = { lesson: "Lesson", practice: "Practice", lab: "Lab", video: "Video", handin: "Hand-in", test: "Test" };

const DueText = ({ dueAt, past }: { dueAt: string | null; past: boolean }) =>
  dueAt ? (
    <>
      {past ? "Was due" : "Due"} <ClockTime at={dueAt} />
    </>
  ) : (
    "No due date"
  );

function NextRow({ a }: { a: StudentAssignment }) {
  const action = assignmentAction(a);
  const behind = a.state === "past_due" && !a.awaiting;
  return (
    <DateRow
      tile={a.dueAt ? <DateTile at={a.dueAt} on={null} /> : <NoDateTile />}
      title={a.title}
      href={action.page}
      kind={isLesson(a.lab?.labId) ? "lesson" : a.kind}
      word={a.test?.kind === "quiz" ? "Quiz" : WORK_WORD[isLesson(a.lab?.labId) ? "lesson" : a.kind]}
      state={
        <>
          {statusWord(a) ?? workLine(a)}
          <FullScreenNote required={a.fullScreen} className="mt-0.5 font-normal" />
        </>
      }
      behind={behind}
      submitBy={a.submitBy}
      action={
        <StartIfAble required={a.fullScreen}>
          <Link href={action.href} className={`btn shrink-0 max-sm:ml-[4.375rem] ${behind ? "btn-main" : "btn-plain"}`} aria-label={`${action.label}: ${a.title}`}>
            {action.label === "Practice" || action.label === "Resume" ? "Keep going" : action.label}
          </Link>
        </StartIfAble>
      }
    >
      <DueText dueAt={a.dueAt} past={behind || a.awaiting === true} />
    </DateRow>
  );
}

/** One piece of work for a parent: how it stands, with nothing to press. */
function WorkRow({ w }: { w: FamilyWork }) {
  const behind = w.state === "past_due";
  return (
    <DateRow
      tile={w.dueAt ? <DateTile at={w.dueAt} on={null} /> : <NoDateTile />}
      title={w.title}
      kind={shownKind(w)}
      word={w.test === "quiz" ? "Quiz" : WORK_WORD[shownKind(w)]}
      state={statusWord(w) ?? "Started"}
      behind={behind}
      submitBy={w.submitBy}
    >
      <DueText dueAt={w.dueAt} past={behind || w.awaiting === true} />
    </DateRow>
  );
}

/* ---- Learning objectives ---- */

export function Objectives({
  objectives,
  description,
  children,
}: {
  objectives: (Omit<Objective, "status"> & { status?: Objective["status"] })[];
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <Card title="Learning objectives" description={description}>
      {objectives.length === 0 ? (
        <p className={empty}>No skills in this unit yet.</p>
      ) : (
        <ul className="divide-y divide-slate-200" data-testid="objectives">
          {objectives.map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-4 px-5 py-2.5 text-sm">
              <span className="min-w-0 text-slate-900 [overflow-wrap:anywhere]">{o.title}</span>
              {o.status && (
                <span className={`flex w-28 shrink-0 items-center gap-2 ${o.status === "proficient" ? "font-semibold text-accent-700" : "text-slate-700"}`}>
                  <LevelIcon status={o.status} />
                  {SKILL_STATE_WORDS[o.status]}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {children}
    </Card>
  );
}

/** Empty, half full, or full with a check: the level without relying on color. */
function LevelIcon({ status }: { status: Objective["status"] }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={`size-4 shrink-0 ${status === "not_started" ? "text-slate-500" : "text-accent-700"}`}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <circle cx="8" cy="8" r="6.5" fill={status === "proficient" ? "currentColor" : "none"} />
      {status === "developing" && <path d="M8 1.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" stroke="none" />}
      {status === "proficient" && <path d="m5 8.2 2 2 4-4.2" stroke="#fff" />}
    </svg>
  );
}

/* ---- Study and practice ---- */

const STUDY_WORD: Record<StudyItem["kind"], string> = { practice: "Practice, not graded", resource: "Reading", notes: "Notes", link: "Link", file: "File" };

/** `hrefOf` null: shown, with nothing to open. */
export function Study({
  items,
  description,
  hrefOf,
  children,
}: {
  items: StudyItem[];
  description: string;
  hrefOf: (item: StudyItem) => string | null;
  children?: React.ReactNode;
}) {
  return (
    <Card title="Study and practice" description={description}>
      {items.length === 0 && <p className={empty}>Nothing here yet.</p>}
      <ul className="divide-y divide-slate-200" data-testid="study">
        {items.map((i) => {
          const href = i.kind === "link" ? i.url : hrefOf(i);
          const label = i.kind === "practice" ? "Practice" : "Open";
          return (
            <li key={`${i.kind}:${i.id}`} className="flex items-center gap-3 px-5 py-2.5 text-sm">
              <KindIcon kind={i.kind} className="size-5 text-navy" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-slate-900 [overflow-wrap:anywhere]">{i.title}</span>
                <span className="block text-slate-600">{i.kind === "link" && i.url ? `Link · ${siteName(i.url)}` : STUDY_WORD[i.kind]}</span>
              </span>
              {href &&
                (i.kind === "link" ? (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="btn btn-plain shrink-0" aria-label={`Open ${i.title} (opens in a new tab)`}>
                    Open ↗
                  </a>
                ) : (
                  <Link href={href} className="btn btn-plain shrink-0" aria-label={`${label}: ${i.title}`}>
                    {label}
                  </Link>
                ))}
            </li>
          );
        })}
      </ul>
      {children}
    </Card>
  );
}

/* ---- The teacher, and the class's resources ---- */

/** Everyone who teaches the class, its main teacher first; helpers by name. */
export function TeacherCard({ contact, others, title }: { contact: Contact; others: OtherTeacher[]; title: string }) {
  return (
    <Card title={title}>
      <div className="divide-y divide-slate-200">
        {[contact, ...others.filter((o) => !o.helper)].map((c, i) => (
          <TeacherDetails key={i} contact={c} />
        ))}
        {others
          .filter((o) => o.helper)
          .map((o, i) => (
            <div key={i} className="px-5 py-4 text-sm" data-testid="teacher-helper">
              <p className="text-base font-bold text-navy">{o.name}</p>
              <p className="mt-1">Helps in {o.periods ? periodsPhrase(false, o.periods) : "this class"}</p>
            </div>
          ))}
      </div>
    </Card>
  );
}

function TeacherDetails({ contact: c }: { contact: Contact }) {
  return (
      <div className="px-5 py-4 text-sm" data-testid="teacher-contact">
        <p className="text-base font-bold text-navy">{c.name}</p>
        {(c.room || c.officeHours) && (
          <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5">
            {c.room && (
              <>
                <dt className="text-slate-600">Room</dt>
                <dd className="[overflow-wrap:anywhere]">{c.room}</dd>
              </>
            )}
            {c.officeHours && (
              <>
                <dt className="text-slate-600">Office hours</dt>
                <dd className="[overflow-wrap:anywhere]">{c.officeHours}</dd>
              </>
            )}
          </dl>
        )}
        {c.noteHtml && <RichContent html={c.noteHtml} level="short" className="mt-2 text-slate-700" />}
        {(c.email || c.bookingUrl) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {c.email && (
              <a href={`mailto:${c.email}`} className="btn btn-plain">
                Email {c.name}
              </a>
            )}
            {c.bookingUrl && (
              <a href={c.bookingUrl} target="_blank" rel="noopener noreferrer" className="btn btn-plain">
                Book a time
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            )}
          </div>
        )}
        {/* Written out too: a school computer may have no mail app to open. */}
        {c.email && <p className="mt-1.5 text-slate-600 [overflow-wrap:anywhere]">{c.email}</p>}
      </div>
  );
}

export function Resources({ syllabusHref, items, children }: { syllabusHref: string | null; items: { title: string; href: string }[]; children?: React.ReactNode }) {
  if (!syllabusHref && items.length === 0 && !children) return null;
  const all = [...(syllabusHref ? [{ title: "Course syllabus", href: syllabusHref }] : []), ...items];
  return (
    <Card title="Class resources">
      {all.length === 0 ? (
        <p className={empty}>Nothing here yet.</p>
      ) : (
        <ul className="space-y-1 px-5 py-3 text-sm" data-testid="class-resources">
          {all.map((r) => (
            <li key={r.href}>
              <Link href={r.href} className={`inline-flex min-h-8 items-center ${linkClass}`}>
                {r.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {children}
    </Card>
  );
}
