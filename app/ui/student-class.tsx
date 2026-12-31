import { CLOSABLE, termName, type Term } from "@/lib/semesters";
import { PageTop } from "@/app/ui/page-top";
import { WayBack } from "@/app/ui/way";
import Link from "next/link";
import { FullScreenNote, StartIfAble } from "@/app/ui/full-screen-need";
import { KindTag } from "@/app/ui/kind-tag";
import { videoCount } from "@/lib/notes";
import { classWorkPath, studentNotesPath, studentResourcePath } from "@/lib/paths";
import { extraCreditText } from "@/lib/star-extra-credit";
import type { MyExtraCredit } from "@/lib/star-extra-credit-data";
import { Card } from "@/app/ui/card";
import { DetailsCaret } from "@/app/ui/caret";
import { RichContent } from "@/app/ui/rich-content";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { EndedClassHeader } from "@/app/ui/student-ended-class";
import { StatusBadge } from "@/app/ui/student-class-list";
import { LocalTime } from "@/app/ui/local-time";
import { AssignmentRow, KindLabel, ROW_LINK, ResourceRow, SkillChip, SubmitHead, assignmentAction, studentSkillsPath, workLine } from "@/app/ui/student-work";
import { openUnitId, skillsWord } from "@/lib/student-pages";
import type { StudentAssignment, StudentCourse, StudentNoteItem, StudentResourceItem, StudentUpcomingItem } from "@/lib/student-pages-data";
import { unitGroups, type UnitGroup } from "@/lib/student-units";
import { SubmitWord } from "@/app/ui/submit-by";
import { statusWord, upNext } from "@/lib/student-unit-page";
import { fileKindText, fileSizeText } from "@/lib/rich-render";
import { siteName, unitFilePath } from "@/lib/unit-links";
import { headingDates } from "@/lib/unit-notes";
import { leadRowLabel, WEEK_COLUMNS, weekRows, type UnitView } from "@/lib/unit-weeks";
import { isLesson, labWord, shownKind } from "@/lib/lessons/kind";

// A student's class page and its tabs ("Student — Class page" and "Student —
// My skills", docs/redesign-phase-6-plan.md §2, §3).

const NAMES = { overview: "Overview", work: "Unit work", skills: "My skills", grades: "Grades", syllabus: "Syllabus" };

/** The top of a class's own pages: the page's name. The class's name and tabs are above it (class-strip.tsx). */
export function StudentClassHeader({
  course,
  tab,
  aside,
}: {
  course: StudentCourse;
  tab: keyof typeof NAMES;
  /** At the right of the name. */
  aside?: React.ReactNode;
}) {
  if (course.ended) return <EndedClassHeader course={course} ended={course.ended} title={NAMES[tab]} />;
  const current = course.units.find((u) => u.id === course.currentUnitId);
  return (
    <PageTop>
      <WayBack />
      <div className="flex items-start justify-between gap-4 sideways:min-h-11 sideways:items-center sideways:pb-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="page-title min-w-0 sideways:truncate">{NAMES[tab]}</h1>
          <p className="text-sm text-slate-600 sideways:hidden">
            <span className="hidden print:inline">{course.name} · </span>
            {[course.periodLabel, current && `Now: ${current.title}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        {aside}
      </div>
    </PageTop>
  );
}

/** A class the student was removed from (or whose period was archived): no content, as before. */
export function StudentClassGone({ name, archived = false }: { name: string; archived?: boolean }) {
  return (
    <>
      <PageTop>
        <WayBack href="/classes" label="Classes" />
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="page-title">{name}</h1>
          <StatusBadge tone="slate">{archived ? "Archived" : "Removed"}</StatusBadge>
        </div>
      </PageTop>
      <Card className="mt-8">
        <p className="px-5 py-6 text-sm text-slate-500">
          {archived
            ? "This class has been archived, so its assignments aren't available."
            : "You're no longer in this class, so its assignments aren't available."}
        </p>
      </Card>
    </>
  );
}

export function UnitWork({
  course,
  openUnit = null,
  view = "list",
  extraCredit = [],
  closedUnits = {},
}: {
  course: StudentCourse;
  openUnit?: string | null;
  view?: UnitView;
  extraCredit?: MyExtraCredit[];
  /** Units whose work all counts in a closed semester, which fold up together. */
  closedUnits?: Record<string, Term>;
}) {
  const groups = unitGroups(course);
  // "‹ Unit" on an item page comes back with that unit open (U4).
  const asked = openUnit && groups.some((g) => g.id === openUnit) ? openUnit : null;
  const active = groups.filter((g) => !closedUnits[g.id]);
  const openId = asked ?? openUnitId(
    active.map((g) => ({ id: g.id, open: g.assignments.filter((a) => a.state === "open") })),
    course.currentUnitId,
  ) ?? active[0]?.id;

  const unit = (g: UnitGroup) => {
    const proficient = g.skills.filter((s) => s.state === "proficient").length;
    const done = g.assignments.filter((a) => a.state === "done").length;
    const isCurrent = g.id === course.currentUnitId;
    return (
      <details
        key={g.id}
        id={`unit-${g.id}`}
        open={g.id === openId}
        className="group panel overflow-hidden"
        data-testid="student-unit"
      >
        <summary className="unit-summary flex cursor-pointer flex-wrap items-center gap-x-3.5 gap-y-1 px-4 py-3 lg:pointer-fine:py-1.5">
          <span className="flex min-w-0 items-center gap-2">
            <DetailsCaret />
            <span className="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-1">
              <span className="unit-name min-w-0 text-base leading-tight font-semibold [overflow-wrap:anywhere] group-open:text-lg">{g.title}</span>
              {isCurrent && <span className="unit-current px-2 text-xs font-semibold">Current</span>}
            </span>
          </span>
          {/* On a phone an open unit's details go on a line of their own, under its name. */}
          <span className="text-sm max-sm:group-open:basis-full max-sm:group-open:pl-[1.375rem]">
            {g.skills.length > 0 && `Proficient in ${proficient} of ${g.skills.length} ${skillsWord(g.skills.length)} in this work · `}
            {g.assignments.length > 0
              ? done === g.assignments.length
                ? `All ${done} done`
                : `${done} of ${g.assignments.length} done`
              : g.resources.length + toOpen(g) > 0
                ? `${g.resources.length + toOpen(g)} to read`
                : "Nothing to do yet"}
          </span>
        </summary>
        <div>
          {g.overviewHtml && (
            <RichContent html={g.overviewHtml} level="full" className="border-b border-slate-100 px-[1.125rem] py-3.5 text-sm text-slate-700" testId="unit-overview" />
          )}
          {view === "week" ? (
            <StudentWeek g={g} />
          ) : (
          <ul className="unit-list">
            {g.assignments.length > 0 && <SubmitHead />}
            {[
              ...g.assignments.map((a) => ({ position: a.position, key: `a:${a.id}`, row: <AssignmentRow key={`a:${a.id}`} a={a} showClass={false} /> })),
              ...g.resources.map((r) => ({ position: r.position, key: `r:${r.id}`, row: <ResourceRow key={`r:${r.id}`} r={r} /> })),
              ...g.notes.map((n) => ({ position: n.position, key: `n:${n.id}`, row: <NoteRow key={`n:${n.id}`} n={n} /> })),
              ...g.upcoming.map((u) => ({ position: u.position, key: `u:${u.id}`, row: <UpcomingRow key={`u:${u.id}`} u={u} /> })),
            ]
              .sort((x, y) => x.position - y.position)
              .map((x) => x.row)}
          </ul>
          )}
          {/* Extra credit for stars (GS3), only what the teacher lets students see. */}
          {extraCredit
            .filter((x) => (x.unitId ? x.unitId === g.id : g.assignments.some((a) => a.kind === "practice" && a.reviewId === x.reviewId)))
            .map((x) => (
              <p key={x.id} className="border-t border-slate-200 px-5 py-3 text-sm text-slate-700" data-testid="student-extra-credit">
                <span className="font-semibold text-amber-900">Extra credit:</span> {x.title} stars ·{" "}
                <strong className="tabular-nums">{extraCreditText(x.points, x.possible)}</strong> points
                {x.starTarget !== null && (
                  <span className="text-slate-500">
                    {" "}
                    · {x.stars} of {x.starTarget} stars
                  </span>
                )}
              </p>
            ))}
          {g.skills.length > 0 && (
            <div className="border-t border-slate-200 px-5 py-4" data-testid="my-skills-here">
              <h3 className="text-base font-semibold text-slate-900">My skills here</h3>
              <p className="mt-1 text-sm text-slate-700">
                You&rsquo;re proficient in{" "}
                <strong>
                  {proficient} of {g.skills.length} {skillsWord(g.skills.length)}
                </strong>{" "}
                ·{" "}
                <Link href={studentSkillsPath(course.id)} className="font-semibold text-brand-700 underline">
                  What to practice next
                </Link>
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {g.skills.map((s) => (
                  <SkillChip key={s.id} skill={s} />
                ))}
              </div>
            </div>
          )}
        </div>
      </details>
    );
  };

  return (
    <div className="mt-8 space-y-4">
      <UpNext course={course} />
      {(course.pinned?.length ?? 0) > 0 && (
        <section aria-labelledby="pinned-title" className="empty-state border-solid px-5 py-4" data-testid="pinned-resources">
          <h2 id="pinned-title" className="text-sm font-semibold text-slate-900">
            Class resources
          </h2>
          <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
            {course.pinned!.map((r) => (
              <li key={r.id}>
                <Link href={studentResourcePath(r.id)} className="font-semibold text-brand-700 underline underline-offset-2">
                  {r.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {groups.length > 0 && course.canSwitchUnitView && <ViewSwitch courseId={course.id} view={view} />}
      {groups.length === 0 && (
        <Card>
          <p className="px-5 py-6 text-sm text-slate-500">
            No assignments in this class yet. They&rsquo;ll appear here when your teacher assigns work.
          </p>
        </Card>
      )}
      {active.map(unit)}
      {CLOSABLE.map((t) => {
        const closed = groups.filter((g) => closedUnits[g.id] === t);
        return (
          closed.length > 0 && (
            <details key={t} open={closed.some((g) => g.id === openId)} className="group/closed panel" data-testid="closed-semester">
              <summary className="cursor-pointer px-5 py-4 hover:bg-gray">
                <span className="text-lg font-bold text-navy">{termName(t)} · Closed</span>{" "}
                <span className="text-sm text-slate-700">{closed.length === 1 ? "1 unit" : `${closed.length} units`} to review and practice. Your grade for it doesn&rsquo;t change.</span>
              </summary>
              <div className="space-y-4 px-3 pb-3">{closed.map(unit)}</div>
            </details>
          )
        );
      })}
    </div>
  );
}

/**
 * List or Week by week (U5), only in a class that lets students switch. The
 * class setting picks where a student starts; switching keeps their choice in the address (?view=week), so Back and a
 * refresh keep it too.
 */
function ViewSwitch({ courseId, view }: { courseId: string; view: UnitView }) {
  const options: { id: UnitView; label: string }[] = [
    { id: "list", label: "List" },
    { id: "week", label: "Week by week" },
  ];
  return (
    <nav aria-label="View" className="flex items-center gap-2 text-sm" data-testid="unit-view-switch">
      <span className="text-slate-600">View:</span>
      <span className="segments">
        {options.map((o) => (
          <Link
            key={o.id}
            href={classWorkPath(courseId, { view: o.id })}
            replace
            scroll={false}
            aria-current={view === o.id ? "page" : undefined}
            className="segment"
          >
            {o.label}
          </Link>
        ))}
      </span>
    </nav>
  );
}

type WeekThing =
  | { kind: "assignment"; position: number; a: StudentAssignment }
  | { kind: "resource"; position: number; r: StudentResourceItem }
  | { kind: "upcoming"; position: number; u: StudentUpcomingItem }
  | { kind: "note"; position: number; n: StudentNoteItem };

const thingKey = (t: WeekThing) =>
  `${t.kind}:${t.kind === "assignment" ? t.a.id : t.kind === "resource" ? t.r.id : t.kind === "upcoming" ? t.u.id : t.n.id}`;

/** A unit as days (U5): each heading starts a row; its work, reading and class notes sit side by side. Only what the student is shown is here. */
function StudentWeek({ g }: { g: UnitGroup }) {
  const things: WeekThing[] = [
    ...g.assignments.map((a) => ({ kind: "assignment" as const, position: a.position, a })),
    ...g.resources.map((r) => ({ kind: "resource" as const, position: r.position, r })),
    ...g.upcoming.map((u) => ({ kind: "upcoming" as const, position: u.position, u })),
    ...g.notes.map((n) => ({ kind: "note" as const, position: n.position, n })),
  ].sort((x, y) => x.position - y.position);
  const rows = weekRows(
    things.map((t) => ({
      t,
      kind: t.kind === "assignment" ? t.a.kind : t.kind === "note" ? t.n.kind : t.kind === "upcoming" ? t.u.kind : "resource",
      ungraded: t.kind === "assignment" && t.a.kind === "video" && (t.a.video?.questionsTotal ?? 0) === 0,
    })),
  );
  if (rows.length === 0) return <p className="border-t border-slate-100 px-5 py-4 text-sm text-slate-500">Nothing here yet.</p>;
  return (
    <div data-testid="student-week">
      <div className="week-heads hidden grid-cols-[10rem_repeat(3,minmax(0,1fr))] gap-3 px-5 py-2 sm:grid">
        <span>Day</span>
        {WEEK_COLUMNS.map((c) => (
          <span key={c.id}>{c.label}</span>
        ))}
      </div>
      <ol>
        {rows.map((row, i) => {
          const h = row.heading?.t.kind === "note" ? row.heading.t.n : null;
          const dates = h ? headingDates(h.startsOn, h.endsOn) : "";
          return (
            <li
              key={h?.id ?? `lead-${i}`}
              className="week-row grid gap-3 px-5 py-3 text-sm sm:grid-cols-[10rem_repeat(3,minmax(0,1fr))]"
              data-testid="student-week-row"
            >
              <div className="week-day">
                <h3 className="font-semibold text-slate-900" data-testid="student-week-day">
                  {h ? h.title : leadRowLabel(rows)}
                </h3>
                {dates && <span className="block text-xs text-slate-600">{dates}</span>}
              </div>
              {WEEK_COLUMNS.map((c) => (
                <div key={c.id} className="min-w-0" data-testid={`student-week-${c.id}`}>
                  <span className="text-xs font-semibold sm:hidden">{c.label}</span>
                  {row[c.id].length === 0 ? (
                    <span className="block text-slate-400" aria-label="Nothing">
                      —
                    </span>
                  ) : (
                    <ul className="space-y-2">
                      {row[c.id].map(({ t }) => (
                        <WeekCell key={thingKey(t)} t={t} />
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** One thing in a day's column: its title (one tap opens it) and one short line. */
function WeekCell({ t }: { t: WeekThing }) {
  const box = "relative rounded-lg border border-itemline bg-white px-2.5 py-2 hover:bg-gray";
  if (t.kind === "note" && t.n.kind === "text") {
    return (
      <li data-testid="student-week-item">
        <RichContent html={t.n.html} level="short" className="text-sm text-slate-700" />
      </li>
    );
  }
  if (t.kind === "note") {
    const n = t.n;
    return (
      <li className={box} data-testid="student-week-item">
        {n.kind === "link" ? (
          <a href={n.url ?? "#"} target="_blank" rel="noopener noreferrer" className={ROW_LINK}>
            {n.title}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : (
          <Link href={openPath(n)} className={ROW_LINK}>
            {n.title}
          </Link>
        )}
        <span className="block text-xs text-slate-500">
          {n.kind === "file" ? noteDetail(n) || "File" : `${n.kind === "link" ? "Link" : "Notes"} · ${noteDetail(n)}`}
        </span>
      </li>
    );
  }
  if (t.kind === "resource") {
    return (
      <li className={box} data-testid="student-week-item">
        <Link href={studentResourcePath(t.r.id)} className={ROW_LINK}>
          {t.r.title}
        </Link>
        <span className="block text-xs text-slate-500">{t.r.opened ? "Read · ✓ Opened" : "Read"}</span>
      </li>
    );
  }
  if (t.kind === "upcoming") {
    return (
      <li className="rounded-lg border border-dashed border-box bg-white px-2.5 py-2 text-slate-500" data-testid="student-week-item">
        <span className="block truncate font-medium">{t.u.title}</span>
        <span className="block text-xs">
          Opens <LocalTime value={t.u.opensAt} weekday />
        </span>
      </li>
    );
  }
  const a = t.a;
  const action = assignmentAction(a);
  const word = statusWord(a);
  return (
    <li className={box} data-testid="student-week-item">
      <Link href={action.page} className={ROW_LINK}>
        {a.title}
      </Link>
      <span className="block text-xs text-slate-500">
        {a.kind === "practice" ? "Practice" : a.kind === "lab" ? labWord(a.lab?.labId) : a.kind === "video" ? "Video" : a.kind === "handin" ? "Hand-in" : a.test?.kind === "quiz" ? "Quiz" : "Test"}
        {a.dueAt && (
          <>
            {" · due "}
            <LocalTime value={a.dueAt} monthDay />
          </>
        )}
        {word && <span className={word === "Done" ? "text-accent-700" : word === "Late" ? "words-late" : word === "Missing" ? "text-amber-700" : ""}> · {word}</span>}
      </span>
      <SubmitWord by={a.submitBy} whole className="block text-xs text-navy" />
    </li>
  );
}

/** Links, files (U3) and notes in a unit: read like resources. */
const toOpen = (g: UnitGroup) => g.notes.filter((n) => n.kind !== "heading" && n.kind !== "text").length;
const openPath = (n: StudentNoteItem) => (n.kind === "notes" ? studentNotesPath(n.id) : unitFilePath(n.id));
/** "phet.colorado.edu", "PDF · 2 MB", "Handout · Answer key · 2 videos". */
const noteDetail = (n: StudentNoteItem) =>
  n.kind === "link"
    ? siteName(n.url ?? "")
    : n.kind === "notes"
      ? [n.handout && "Handout", n.answerKey && "Answer key", n.videos && videoCount(n.videos)].filter(Boolean).join(" · ")
      : n.file
        ? `${fileKindText(n.file.mime)} · ${fileSizeText(n.file.bytes)}`
        : "";

/** A heading (with its dates) or a short note (U2), a link, a file (U3) or notes, in the unit's list. */
function NoteRow({ n }: { n: StudentNoteItem }) {
  if (n.kind !== "heading" && n.kind !== "text") {
    // Like a resource's row (R3): a word tag, the title, and one action.
    const detail = noteDetail(n);
    const tag = <KindTag kind={n.kind} tile />;
    const titleClass = ROW_LINK;
    const actionClass = "relative z-10 w-24 text-right text-sm font-semibold text-brand-700 hover:text-brand-800";
    return (
      <li className="relative flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 hover:bg-slate-50" data-testid={`student-${n.kind}`}>
        {tag}
        <div className="min-w-0 flex-1 basis-48">
          {n.kind === "link" ? (
            <a href={n.url ?? "#"} target="_blank" rel="noopener noreferrer" className={titleClass}>
              {n.title}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : (
            <Link href={openPath(n)} className={titleClass}>
              {n.title}
            </Link>
          )}
          {detail && <span className="block text-xs text-slate-500">{detail}</span>}
        </div>
        {n.kind === "link" ? (
          <a href={n.url ?? "#"} target="_blank" rel="noopener noreferrer" className={actionClass} aria-hidden tabIndex={-1}>
            Open ↗
          </a>
        ) : (
          <Link href={openPath(n)} className={actionClass} aria-hidden tabIndex={-1}>
            Open &rarr;
          </Link>
        )}
      </li>
    );
  }
  if (n.kind === "heading") {
    const dates = headingDates(n.startsOn, n.endsOn);
    return (
      <li className="unit-heading px-4 py-2" data-testid="student-heading">
        <h3 className="text-base font-semibold">
          {n.title}
          {dates && (
            <>
              <span className="sr-only"> · </span>
              <span className="ml-3.5 inline-block text-sm font-normal text-ink">{dates}</span>
            </>
          )}
        </h3>
      </li>
    );
  }
  return (
    <li className="px-5 py-3" data-testid="student-text">
      <RichContent html={n.html} level="short" className="text-sm text-slate-700" />
    </li>
  );
}

/** Practice or a lab that opens later (U4, decision 2): its title and the day, so students can plan. Not a link yet. */
function UpcomingRow({ u }: { u: StudentUpcomingItem }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 text-slate-500" data-testid="student-upcoming">
      <KindLabel kind={shownKind(u)} />
      <span className="min-w-0 flex-1 basis-48 truncate font-medium">{u.title}</span>
      <span className="text-sm">
        Opens <LocalTime value={u.opensAt} weekday />
      </span>
    </li>
  );
}

/**
 * Up next (U4): the 3 nearest things to do, each with when it's due, how it
 * stands and one button. Comes first on the class page, so "what's due
 * tomorrow?" takes a glance.
 */
function UpNext({ course }: { course: StudentCourse }) {
  // An attempt that opens later isn't something to do yet.
  const items = upNext(course.assignments.filter((a) => !a.test?.toTake?.opensAt), new Date());
  return (
    <section aria-labelledby="up-next-title" className="panel overflow-hidden" data-testid="up-next">
      <h2 id="up-next-title" className="bar px-5 py-3 text-lg font-semibold">
        Up next
      </h2>
      {items.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-600">Nothing due right now.</p>
      ) : (
        <ul className="divide-y divide-slate-200 px-5">
          {items.map((a) => (
            <UpNextRow key={`${a.kind}:${a.id}`} a={a} />
          ))}
        </ul>
      )}
    </section>
  );
}

function UpNextRow({ a }: { a: StudentAssignment }) {
  const action = assignmentAction(a);
  const word = statusWord(a);
  return (
    <li className="relative flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5" data-testid="up-next-item">
      <KindLabel kind={isLesson(a.lab?.labId) ? "lesson" : a.kind} testKind={a.test?.kind} />
      <div className="min-w-0 flex-1 basis-48">
        <Link href={action.page} className={ROW_LINK}>
          {a.title}
        </Link>
        <p className="mt-0.5 text-sm text-slate-600">
          {a.dueAt ? (
            <>
              Due <LocalTime value={a.dueAt} />
            </>
          ) : (
            "No due date"
          )}
          {" · "}
          <span className={word === "Late" ? "font-medium words-late" : word === "Missing" ? "font-medium text-amber-700" : undefined} data-testid="up-next-status">
            {word ?? workLine(a)}
          </span>
        </p>
        <FullScreenNote required={a.fullScreen} className="mt-0.5" />
      </div>
      <SubmitWord by={a.submitBy} whole className="text-sm text-slate-900 sm:w-44" />
      <span className="sm:flex sm:min-w-32 sm:justify-end">
        <StartIfAble required={a.fullScreen}>
          <Link href={action.href} className={`relative z-10 ${primaryButtonClass}`}>
            {action.label === "Practice" || action.label === "Resume" ? "Keep going" : action.label}
          </Link>
        </StartIfAble>
      </span>
    </li>
  );
}
