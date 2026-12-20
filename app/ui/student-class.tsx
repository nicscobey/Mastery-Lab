import Link from "next/link";
import { classSyllabusPath, studentResourcePath } from "@/lib/paths";
import { Card } from "@/app/ui/card";
import { RichContent } from "@/app/ui/rich-content";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { StatusBadge } from "@/app/ui/student-class-list";
import { LocalTime } from "@/app/ui/local-time";
import { AssignmentRow, KindLabel, ROW_LINK, ResourceRow, SkillChip, assignmentAction, studentSkillsPath, workLine } from "@/app/ui/student-work";
import { openUnitId, skillsWord } from "@/lib/student-pages";
import type { StudentAssignment, StudentCourse, StudentNoteItem, StudentResourceItem, StudentSkill, StudentUpcomingItem } from "@/lib/student-pages-data";
import { statusWord, upNext } from "@/lib/student-unit-page";
import { fileKindText, fileSizeText } from "@/lib/rich-render";
import { siteName, unitFilePath } from "@/lib/unit-links";
import { headingDates } from "@/lib/unit-notes";

// A student's class page and its tabs ("Student — Class page" and "Student —
// My skills", docs/redesign-phase-6-plan.md §2, §3).

export function StudentClassHeader({ course, tab }: { course: StudentCourse; tab: "work" | "skills" | "syllabus" }) {
  const current = course.units.find((u) => u.id === course.currentUnitId);
  const tabs = [
    { id: "work", label: "Unit work", href: `/classes/${course.id}` },
    { id: "skills", label: "My skills", href: studentSkillsPath(course.id) },
    ...(course.hasSyllabus || tab === "syllabus" ? [{ id: "syllabus", label: "Syllabus", href: classSyllabusPath(course.id) }] : []),
  ];
  return (
    <header className="space-y-4">
      <Link href="/classes" className="text-sm font-medium text-slate-600 hover:text-slate-900">
        &larr; Classes
      </Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{course.name}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {[course.periodLabel, current && `Now: ${current.title}`].filter(Boolean).join(" · ")}
        </p>
      </div>
      <nav aria-label="Class" className="flex gap-7 overflow-x-auto border-b border-slate-200">
        {tabs.map((t) => (
          <Link
            key={t.id}
            href={t.href}
            aria-current={t.id === tab ? "page" : undefined}
            className={`-mb-px border-b-2 px-0.5 py-2.5 text-sm font-medium ${
              t.id === tab
                ? "border-brand-600 font-semibold text-brand-800"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

/** A class the student was removed from (or whose period was archived): no content, as before. */
export function StudentClassGone({ name, archived = false }: { name: string; archived?: boolean }) {
  return (
    <>
      <Link href="/classes" className="text-sm font-medium text-slate-600 hover:text-slate-900">
        &larr; Classes
      </Link>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{name}</h1>
        <StatusBadge tone="slate">{archived ? "Archived" : "Removed"}</StatusBadge>
      </div>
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

type UnitGroup = {
  id: string;
  title: string;
  assignments: StudentAssignment[];
  skills: StudentSkill[];
  /** Visible resources (R3), placed among the work by position. */
  resources: StudentResourceItem[];
  /** Shown headings and text (U2), placed among the work by position. */
  notes: StudentNoteItem[];
  /** Practice and labs that open later (U4): "Opens Mon, Jan 12". */
  upcoming: StudentUpcomingItem[];
  /** The unit's overview (U2); "" if none. */
  overviewHtml: string;
};

/** Units with work for the student: current first, then newest first; "Other assignments" last. */
function unitGroups(course: StudentCourse): UnitGroup[] {
  const byUnit = (unitId: string | null) =>
    course.assignments
      .filter((a) => a.unitId === unitId)
      .sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
  const groups: UnitGroup[] = course.units.map((u) => ({
    id: u.id,
    title: u.title,
    assignments: byUnit(u.id),
    skills: course.skills.filter((s) => s.unitId === u.id),
    resources: (course.resources ?? []).filter((r) => r.unitId === u.id),
    notes: (course.notes ?? []).filter((n) => n.unitId === u.id),
    upcoming: (course.upcoming ?? []).filter((x) => x.unitId === u.id),
    overviewHtml: u.overviewHtml ?? "",
  }));
  const known = new Set(course.units.map((u) => u.id));
  const other = course.assignments
    .filter((a) => a.unitId === null || !known.has(a.unitId))
    .sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
  groups.push({
    id: "other",
    title: "Other assignments",
    assignments: other,
    skills: course.skills.filter((s) => s.unitId === null || !known.has(s.unitId)),
    resources: (course.resources ?? []).filter((r) => r.unitId === null || !known.has(r.unitId)),
    notes: (course.notes ?? []).filter((n) => n.unitId === null || !known.has(n.unitId)),
    upcoming: (course.upcoming ?? []).filter((x) => x.unitId === null || !known.has(x.unitId)),
    overviewHtml: "",
  });
  return groups.filter(
    (g) => g.assignments.length > 0 || g.resources.length > 0 || g.notes.length > 0 || g.upcoming.length > 0 || g.overviewHtml !== "",
  );
}

export function UnitWork({ course, openUnit = null }: { course: StudentCourse; openUnit?: string | null }) {
  const groups = unitGroups(course);
  // "‹ Unit" on an item page comes back with that unit open (U4).
  const asked = openUnit && groups.some((g) => g.id === openUnit) ? openUnit : null;
  const openId = asked ?? openUnitId(
    groups.map((g) => ({ id: g.id, open: g.assignments.filter((a) => a.state === "open") })),
    course.currentUnitId,
  ) ?? groups[0]?.id;

  return (
    <div className="mt-8 space-y-4">
      <UpNext course={course} />
      {(course.pinned?.length ?? 0) > 0 && (
        <section aria-labelledby="pinned-title" className="rounded-xl border border-violet-200 bg-violet-50/60 px-5 py-4" data-testid="pinned-resources">
          <h2 id="pinned-title" className="text-sm font-semibold text-slate-900">
            Class resources
          </h2>
          <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
            {course.pinned!.map((r) => (
              <li key={r.id}>
                <Link href={studentResourcePath(r.id)} className="font-medium text-brand-700 underline-offset-2 hover:underline">
                  {r.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {groups.length === 0 && (
        <Card>
          <p className="px-5 py-6 text-sm text-slate-500">
            No assignments in this class yet. They&rsquo;ll appear here when your teacher assigns work.
          </p>
        </Card>
      )}
      {groups.map((g) => {
        const proficient = g.skills.filter((s) => s.state === "proficient").length;
        const done = g.assignments.filter((a) => a.state === "done").length;
        const isCurrent = g.id === course.currentUnitId;
        return (
          <details
            key={g.id}
            id={`unit-${g.id}`}
            open={g.id === openId}
            className="group overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
            data-testid="student-unit"
          >
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-5 py-4 hover:bg-slate-50">
              <span className="flex items-center gap-2">
                <span className="font-semibold text-slate-900">{g.title}</span>
                {isCurrent && <StatusBadge tone="accent">Current</StatusBadge>}
              </span>
              <span className="text-sm text-slate-500">
                {g.skills.length > 0 && `Proficient in ${proficient} of ${g.skills.length} ${skillsWord(g.skills.length)} · `}
                {g.assignments.length > 0
                  ? done === g.assignments.length
                    ? `All ${done} done`
                    : `${done} of ${g.assignments.length} done`
                  : g.resources.length + toOpen(g) > 0
                    ? `${g.resources.length + toOpen(g)} to read`
                    : "Nothing to do yet"}
              </span>
            </summary>
            <div className="border-t border-slate-100">
              {g.overviewHtml && (
                <RichContent html={g.overviewHtml} level="full" className="px-5 pt-4 text-sm text-slate-700" testId="unit-overview" />
              )}
              {g.skills.length > 0 && (
                <div className="px-5 py-4" data-testid="my-skills-here">
                  <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">My skills here</h3>
                  <p className="mt-1 text-sm text-slate-700">
                    You&rsquo;re proficient in{" "}
                    <strong>
                      {proficient} of {g.skills.length} {skillsWord(g.skills.length)}
                    </strong>{" "}
                    ·{" "}
                    <Link href={studentSkillsPath(course.id)} className="font-medium text-brand-700 hover:text-brand-800">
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
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {[
                  ...g.assignments.map((a) => ({ position: a.position, key: `a:${a.id}`, row: <AssignmentRow key={`a:${a.id}`} a={a} showClass={false} /> })),
                  ...g.resources.map((r) => ({ position: r.position, key: `r:${r.id}`, row: <ResourceRow key={`r:${r.id}`} r={r} /> })),
                  ...g.notes.map((n) => ({ position: n.position, key: `n:${n.id}`, row: <NoteRow key={`n:${n.id}`} n={n} /> })),
                  ...g.upcoming.map((u) => ({ position: u.position, key: `u:${u.id}`, row: <UpcomingRow key={`u:${u.id}`} u={u} /> })),
                ]
                  .sort((x, y) => x.position - y.position)
                  .map((x) => x.row)}
              </ul>
            </div>
          </details>
        );
      })}

      <Card className="p-5">
        <h2 className="text-base font-semibold text-slate-900">Practice on your own</h2>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-600">Try a lab in free play. It doesn&rsquo;t count for a grade.</p>
          <Link href="/labs" className={secondaryButtonClass}>
            Labs
          </Link>
        </div>
      </Card>
    </div>
  );
}

/** Links and files in a unit (U3): read like resources. */
const toOpen = (g: UnitGroup) => g.notes.filter((n) => n.kind === "link" || n.kind === "file").length;

/** A heading (with its dates) or a short note (U2), a link or a file (U3), in the unit's list. */
function NoteRow({ n }: { n: StudentNoteItem }) {
  if (n.kind === "link" || n.kind === "file") {
    // Like a resource's row (R3): a word tag, the title, and one action.
    const detail = n.kind === "link" ? siteName(n.url ?? "") : n.file ? `${fileKindText(n.file.mime)} · ${fileSizeText(n.file.bytes)}` : "";
    const tag = (
      <span className="inline-flex w-16 shrink-0 justify-center rounded-md bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-800">
        {n.kind === "link" ? "Link" : "File"}
      </span>
    );
    const titleClass = ROW_LINK;
    const actionClass = "relative z-10 w-24 text-right text-sm font-semibold text-brand-700 hover:text-brand-800";
    return (
      <li className="relative flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 hover:bg-slate-50" data-testid={n.kind === "link" ? "student-link" : "student-file"}>
        {tag}
        <div className="min-w-0 flex-1 basis-48">
          {n.kind === "link" ? (
            <a href={n.url ?? "#"} target="_blank" rel="noopener noreferrer" className={titleClass}>
              {n.title}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : (
            <Link href={unitFilePath(n.id)} className={titleClass}>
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
          <Link href={unitFilePath(n.id)} className={actionClass} aria-hidden tabIndex={-1}>
            Open &rarr;
          </Link>
        )}
      </li>
    );
  }
  if (n.kind === "heading") {
    const dates = headingDates(n.startsOn, n.endsOn);
    return (
      <li className="bg-slate-50 px-5 pt-4 pb-2" data-testid="student-heading">
        <h3 className="text-sm font-semibold tracking-wide text-slate-900">
          {n.title}
          {dates && <span className="font-normal text-slate-500"> · {dates}</span>}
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
      <KindLabel kind={u.kind} />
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
  const items = upNext(course.assignments, new Date());
  return (
    <section aria-labelledby="up-next-title" className="rounded-xl border border-brand-200 bg-brand-50/50 px-5 py-4" data-testid="up-next">
      <h2 id="up-next-title" className="text-base font-semibold text-slate-900">
        Up next
      </h2>
      {items.length === 0 ? (
        <p className="mt-1 text-sm text-slate-600">Nothing due right now.</p>
      ) : (
        <ul className="mt-2 divide-y divide-brand-100">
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
  const late = word === "Missing" || word === "Late";
  return (
    <li className="relative flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5" data-testid="up-next-item">
      <KindLabel kind={a.kind} testKind={a.test?.kind} />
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
          <span className={late ? "font-medium text-amber-700" : undefined} data-testid="up-next-status">
            {word ?? workLine(a)}
          </span>
        </p>
      </div>
      <Link href={action.href} className={`relative z-10 ${primaryButtonClass}`}>
        {action.label === "Practice" || action.label === "Resume" ? "Keep going" : action.label}
      </Link>
    </li>
  );
}
