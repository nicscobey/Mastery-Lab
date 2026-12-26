import Link from "next/link";
import { DetailsCaret } from "@/app/ui/caret";
import { LockIcon } from "@/app/ui/closed-class";
import { LocalTime } from "@/app/ui/local-time";
import { PagePicker, PageTabs } from "@/app/ui/page-tabs";
import { PageTop, backLinkClass } from "@/app/ui/page-top";
import { GradeLines } from "@/app/ui/past-classes";
import { PrintPage } from "@/app/ui/print-page";
import { RichContent } from "@/app/ui/rich-content";
import { SkillChip, assignmentAction, studentSkillsPath, workLine } from "@/app/ui/student-work";
import { gradeText } from "@/lib/class-grade";
import type { LookBack } from "@/lib/class-grade-data";
import { things } from "@/lib/class-copy";
import { classGradesPath, classSyllabusPath, classWorkPath, studentResourcePath } from "@/lib/paths";
import { formatSchoolYear } from "@/lib/school-year";
import type { EndedClass, StudentAssignment, StudentCourse } from "@/lib/student-pages-data";
import { unitGroups, type UnitGroup } from "@/lib/student-units";
import { siteName, unitFilePath } from "@/lib/unit-links";
import { headingDates } from "@/lib/unit-notes";
import { isLesson } from "@/lib/lessons/kind";

// A class an admin closed, for the student who was in it
// (docs/school-years-design.md §7): everything opens, nothing can be handed
// in, started or practiced.

export function EndedNote({ ended, text }: { ended: EndedClass; text: string }) {
  return (
    <p className="flex items-start gap-2.5 rounded-lg border border-slate-400 bg-weekgray px-4 py-3 text-sm print:border-0 print:px-0" data-testid="class-ended">
      <LockIcon className="mt-0.5 size-5 shrink-0" />
      <span>
        <b>
          This class ended <LocalTime value={ended.closedAt} dateOnly />.
        </b>{" "}
        {text}
      </span>
    </p>
  );
}

export function EndedClassHeader({ course, ended, tab }: { course: StudentCourse; ended: EndedClass; tab: string }) {
  const tabs = [
    { id: "work", label: "Unit work", href: classWorkPath(course.id) },
    ...(course.skills.length > 0 || tab === "skills" ? [{ id: "skills", label: "My skills", href: studentSkillsPath(course.id) }] : []),
    { id: "grades", label: "Grades", href: classGradesPath(course.id) },
    ...(course.hasSyllabus || tab === "syllabus" ? [{ id: "syllabus", label: "Syllabus", href: classSyllabusPath(course.id) }] : []),
  ];
  return (
    <>
      <PageTop tabs>
        <Link href="/classes" className={`${backLinkClass} sideways:hidden print:hidden`}>
          ← Classes
        </Link>
        <div className="flex items-start justify-between gap-4 sideways:min-h-11 sideways:items-center sideways:pb-1">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
            <h1 className="page-title min-w-0 sideways:truncate">{course.name}</h1>
            <p className="text-sm text-slate-600 sideways:hidden">{[formatSchoolYear(ended.schoolYear), ended.teacher, course.periodLabel].filter(Boolean).join(" · ")}</p>
          </div>
          <PagePicker tabs={tabs} current={tab} label="Class" />
          <PrintPage />
        </div>
        <PageTabs tabs={tabs} current={tab} label="Class" shared />
      </PageTop>
      <div className="mb-4">
        <EndedNote ended={ended} text="Everything you did is here to look back at. You can’t hand in or retake anything." />
      </div>
    </>
  );
}

/** Its units and what the student got on each thing, with the class's grades beside them. */
export function EndedWork({ course, back, openUnit }: { course: StudentCourse; back: LookBack; openUnit: string | null }) {
  // From the first unit to the last: the order the class did them in.
  const groups = unitGroups(course).sort((a, b) => place(course, a) - place(course, b));
  const openId = groups.some((g) => g.id === openUnit) ? openUnit : groups[0]?.id;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <section className="panel overflow-hidden" aria-labelledby="your-grades" data-testid="your-grades">
        <h2 id="your-grades" className="bar px-4 py-2 text-lg font-bold">
          Your grades
        </h2>
        <div className="px-4 py-3">
          <GradeLines lines={back.lines} />
          <Link href={classGradesPath(course.id)} className="mt-2 inline-block text-sm font-semibold text-brand-700 underline underline-offset-2 print:hidden">
            See every score
          </Link>
        </div>
      </section>
      <div className="space-y-4">
        {groups.length === 0 && <p className="empty-state px-5 py-6 text-sm">This class had no work in it.</p>}
        {groups.map((g) => (
          <Unit key={g.id} g={g} back={back} open={g.id === openId} teacher={course.ended?.teacher ?? null} />
        ))}
      </div>
    </div>
  );
}

const place = (course: StudentCourse, g: UnitGroup) => course.units.find((u) => u.id === g.id)?.position ?? Number.MAX_SAFE_INTEGER;

function Unit({ g, back, open, teacher }: { g: UnitGroup; back: LookBack; open: boolean; teacher: string | null }) {
  const rows = [
    ...g.assignments.map((a) => ({ position: a.position, key: `${a.kind}:${a.id}`, row: <Work a={a} got={a.activityId ? back.items.get(a.activityId) : undefined} teacher={teacher} /> })),
    ...g.resources.map((r) => ({ position: r.position, key: `resource:${r.id}`, row: <Thing href={studentResourcePath(r.id)} title={r.title} detail="Reading" /> })),
    ...g.notes.map((n) => ({
      position: n.position,
      key: `note:${n.id}`,
      row:
        n.kind === "heading" ? (
          <h3 className="font-bold text-navy">{[n.title, headingDates(n.startsOn, n.endsOn)].filter(Boolean).join(" · ")}</h3>
        ) : n.kind === "text" ? (
          <RichContent html={n.html} level="short" className="text-sm" />
        ) : (
          <Thing href={n.kind === "link" ? (n.url ?? "#") : unitFilePath(n.id)} title={n.title} detail={n.kind === "link" ? `Link · ${siteName(n.url ?? "")}` : "File"} away={n.kind === "link"} />
        ),
    })),
  ].sort((x, y) => x.position - y.position);
  const count = g.assignments.length + g.resources.length + g.notes.filter((n) => n.kind === "link" || n.kind === "file").length;
  return (
    <details open={open} className="group panel overflow-hidden" id={`unit-${g.id}`} data-testid="ended-unit">
      <summary className="unit-summary flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
        <DetailsCaret />
        <h2 className="unit-name min-w-0 flex-1 text-base font-semibold wrap-anywhere">{g.title}</h2>
        <span className="text-sm">{things(count)}</span>
      </summary>
      {g.overviewHtml && <RichContent html={g.overviewHtml} level="full" className="border-t border-slate-300 px-4 py-3 text-sm" />}
      <ul className="divide-y divide-slate-300 border-t border-slate-300 text-sm">
        {rows.map((r) => (
          <li key={r.key} className="px-4 py-2.5" data-testid="ended-item">
            {r.row}
          </li>
        ))}
        {g.skills.length > 0 && (
          <li className="flex flex-wrap items-center gap-2 px-4 py-3">
            <b className="mr-1">My skills here</b>
            {g.skills.map((s) => (
              <SkillChip key={s.id} skill={s} />
            ))}
          </li>
        )}
      </ul>
    </details>
  );
}

const WORDS = { practice: "Practice", lab: "Lab", video: "Video", handin: "Hand-in", test: "Test" } as const;

function Work({ a, got, teacher }: { a: StudentAssignment; got?: { percent: number | null; points: number; note: boolean }; teacher: string | null }) {
  const line = a.excused || !got || got.percent === null ? endedLine(a) : null;
  return (
    <div className="flex items-center justify-between gap-4">
      <Thing
        href={assignmentAction(a).page}
        title={a.title}
        detail={[a.kind === "test" && a.test?.kind === "quiz" ? "Quiz" : isLesson(a.lab?.labId) ? "Lesson" : WORDS[a.kind], got?.note && `A note from ${teacher ?? "your teacher"}`].filter(Boolean).join(" · ")}
      />
      {line ? (
        <span className="shrink-0 text-right text-slate-600">{line}</span>
      ) : (
        <span className="shrink-0 text-right tabular-nums" data-testid="ended-score">
          <b className="block">
            {round((got!.percent! * got!.points) / 100)} of {round(got!.points)}
          </b>
          {gradeText(got!.percent!)}
        </span>
      )}
    </div>
  );
}

const round = (n: number) => String(Math.round(n * 100) / 100);
/** Nothing is waiting to be started any more, or taken again. */
function endedLine(a: StudentAssignment) {
  const test = a.test && { ...a.test, anotherAttempt: false, status: a.test.status === "submitted" ? a.test.status : ("closed" as const) };
  return workLine({ ...a, test }).replace("Not started", "Not done").replace(" · Watching", " · Not finished");
}

function Thing({ href, title, detail, away = false }: { href: string; title: string; detail: string; away?: boolean }) {
  return (
    <div className="min-w-0">
      {away ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">
          {title}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ) : (
        <Link href={href} className="font-semibold underline underline-offset-2">
          {title}
        </Link>
      )}
      <p className="text-slate-600">{detail}</p>
    </div>
  );
}
