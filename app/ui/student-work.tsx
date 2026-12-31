import Link from "next/link";
import { FullScreenNote, StartIfAble } from "@/app/ui/full-screen-need";
import { KindTag } from "@/app/ui/kind-tag";
import { LinkedResourceLine } from "@/app/ui/linked-resources";
import { LocalTime } from "@/app/ui/local-time";
import { ProgressBar } from "@/app/ui/progress-bar";
import { SubmitWord } from "@/app/ui/submit-by";
import { myLabAction, myLabProgressText } from "@/lib/lab-grades";
import { labPageHref, labRunHref } from "@/lib/labs/registry";
import type { StudentAssignment, StudentResourceItem, StudentSkill, StudentTest } from "@/lib/student-pages-data";
import { studentHandInPath, studentResourcePath, studentTestPath, studentVideoPath } from "@/lib/paths";
import { questionsLabel, scoreText } from "@/lib/video-questions";
import { formatTime, lengthLabel, VIDEO_STATUS_LABELS } from "@/lib/videos";
import { takesFiles, type SubmitBy } from "@/lib/submit-by";
import { SKILL_STATE_WORDS, skillsWord } from "@/lib/student-pages";
import { statusWord } from "@/lib/student-unit-page";
import { isLesson } from "@/lib/lessons/kind";

// Pieces shared by the student's Home, class page and My skills
// (docs/redesign-phase-6-plan.md).

export const assignmentPath = (id: string) => `/assignments/${id}`;
export const attemptPath = (id: string) => `/attempts/${id}`;
export const studentSkillsPath = (courseId: string) => `/classes/${courseId}/skills`;

/**
 * "Practice", "Lab", "Quiz", "Test", "Video", "Hand-in" or "Read", in the
 * same quiet look as the teacher's units page (app/ui/kind-tag.tsx).
 */
export function KindLabel({ kind = "practice", testKind }: { kind?: "practice" | "lab" | "lesson" | "test" | "video" | "handin" | "resource"; testKind?: "quiz" | "test" }) {
  const word = kind === "test" ? (testKind === "quiz" ? "Quiz" : "Test") : kind === "resource" ? "Read" : undefined;
  return <KindTag kind={kind} word={word} tile />;
}

function LinkedResources({ a }: { a: StudentAssignment }) {
  return <LinkedResourceLine kind={a.kind} resources={a.resources} className="relative z-10 basis-full text-sm text-slate-600 sm:pl-34" />;
}

/**
 * A row's title link covers the whole row (U4: one big link, easy to tap on
 * a phone); its buttons and "Stuck? Review:" links sit above it.
 */
export const ROW_LINK =
  "block truncate font-semibold text-slate-900 hover:underline after:absolute after:inset-0 after:content-['']";

/** How it's submitted: its own column under SubmitHead, or in whole words where a row wraps. */
function SubmitCell({ by }: { by: SubmitBy }) {
  return (
    <span className="relative z-10 text-sm text-slate-900 lg:w-32">
      <SubmitWord by={by} className="max-lg:hidden" />
      <SubmitWord by={by} whole className="lg:hidden" />
    </span>
  );
}

/** The heading over that column (hidden where rows wrap). */
export function SubmitHead() {
  return (
    <li className="flex gap-x-4 px-5 py-1.5 text-xs font-semibold text-slate-600 max-lg:hidden" aria-hidden="true" data-testid="submit-head">
      <span className="flex-1" />
      <span className="w-32">Submit</span>
      <span className="w-60" />
      <span className="w-32" />
    </li>
  );
}

/** A resource in a unit: something to read, never due (R3). */
export function ResourceRow({ r }: { r: StudentResourceItem }) {
  return (
    <li className="relative flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 hover:bg-slate-50" data-testid="student-resource">
      <KindLabel kind="resource" />
      <div className="min-w-0 flex-1 basis-48">
        <Link href={studentResourcePath(r.id)} className={ROW_LINK}>
          {r.title}
        </Link>
      </div>
      {r.opened && (
        <span className="text-sm font-medium text-accent-700" data-testid="resource-opened">
          ✓ Opened
        </span>
      )}
      <Link href={studentResourcePath(r.id)} className="relative z-10 w-24 text-right text-sm font-semibold text-brand-700 underline underline-offset-2">
        {r.opened ? "Read again" : "Read"} &rarr;
      </Link>
    </li>
  );
}

/** Where a row's title and button go. Labs: the lab's page, or straight back into the attempt in progress. */
export function assignmentAction(a: StudentAssignment) {
  if (a.kind === "handin") {
    const page = studentHandInPath(a.id);
    const h = a.handIn;
    // On paper or in class there's nothing to add here: the page says what to do.
    if (!takesFiles(a.submitBy) || h?.paper === "in") return { label: "See details", href: page, page };
    if (h?.status === "handed_in") return { label: "See what you handed in", href: page, page };
    if (h?.status === "draft") return { label: "Finish handing in", href: page, page };
    return { label: "Hand in", href: page, page };
  }
  if (a.kind === "video") {
    const page = studentVideoPath(a.id);
    const v = a.video;
    if (v?.finished) return { label: "Watch again", href: page, page };
    if (v?.status === "in_progress" && v.positionSeconds !== null && v.positionSeconds > v.startSeconds + 1) {
      return { label: `Keep watching from ${formatTime(v.positionSeconds - v.startSeconds)}`, href: page, page };
    }
    return { label: "Start watching", href: page, page };
  }
  if (a.kind === "test") {
    const page = studentTestPath(a.id);
    if (a.test?.anotherAttempt) return { label: `Start attempt ${a.test.attemptsUsed + 1}`, href: `${page}?attempt=next`, page };
    return { label: a.test?.status === "in_progress" ? "Resume" : "Start", href: page, page };
  }
  if (a.kind === "lab" && a.lab) {
    const page = labPageHref(a.lab.labId, a.id);
    if (a.lab.inProgressAttemptId) return { label: "Resume", href: labRunHref(a.lab.labId, "guided", { assignment: a.id, me: a.lab.studentId }), page };
    return { label: "Start", href: page, page };
  }
  if (a.inProgressAttemptId) return { label: "Resume", href: attemptPath(a.inProgressAttemptId), page: assignmentPath(a.id) };
  return { label: a.answered ? "Practice" : "Start", href: assignmentPath(a.id), page: assignmentPath(a.id) };
}

/** The progress line under the bar: skills for practice, the trial or best score for a lab. */
export function workLine(a: StudentAssignment) {
  if (a.excused) return "Excused";
  if (a.kind === "video") return videoLine(a);
  if (a.kind === "handin") return handInLine(a);
  if (a.kind === "test" && a.test) return testLine(a.test);
  if (a.kind === "lab" && a.lab) return myLabProgressText(a.lab) ?? "Not started";
  return skillsLine(a);
}

export function skillsLine(a: { skillsProficient: number; skillsTotal: number }) {
  return `${a.skillsProficient} of ${a.skillsTotal} ${skillsWord(a.skillsTotal)} proficient`;
}

/** "Not handed in", "2 pages saved as a draft", "Handed in · 4 pages", "Handed in late · 4 pages". */
export function handInLine(a: StudentAssignment) {
  const h = a.handIn;
  if (!h) return "Hand-in";
  if (h.status === "handed_in") {
    if (h.paper === "in" && h.pageCount === null) return a.submitBy === "class" ? "Done in class" : "Handed in on paper";
    const pages = h.pageCount === null ? "" : ` · ${h.pageCount} ${h.pageCount === 1 ? "page" : "pages"}`;
    return `${h.late ? "Handed in late" : "Handed in"}${pages}`;
  }
  if (a.submitBy === "class") return "Nothing to submit";
  if (a.awaiting) return "Not checked in yet";
  if (h.status === "draft" && takesFiles(a.submitBy)) return `${h.draftPages} ${h.draftPages === 1 ? "page" : "pages"} saved, not handed in`;
  return "Not handed in";
}

/** "12 min · Watching", "Watched"; with questions "12 min · 4 questions", "1 of 4 answered", "Finished · 3 of 4 pts". */
export function videoLine(a: StudentAssignment) {
  const v = a.video;
  if (!v) return "Video";
  if (v.excused && !v.finished) return "Excused";
  if (v.questionsTotal === 0) return [lengthLabel(v.lengthSeconds), VIDEO_STATUS_LABELS[v.status]].filter(Boolean).join(" · ");
  if (v.finished) return v.pointsPossible > 0 ? `Finished · ${scoreText(v.pointsEarned, v.pointsPossible)}` : "Finished";
  if (v.questionsDone > 0) return `${v.questionsDone} of ${v.questionsTotal} answered`;
  return [lengthLabel(v.lengthSeconds), questionsLabel(v.questionsTotal, v.pointsPossible), v.status === "in_progress" ? "Watching" : null].filter(Boolean).join(" · ");
}

/** One assignment: label, title, class, progress, due date and its button. */
export function AssignmentRow({ a, showClass = true }: { a: StudentAssignment; showClass?: boolean }) {
  const action = assignmentAction(a);
  if (a.excused) return <ExcusedRow a={a} href={action.page} showClass={showClass} />;
  if (a.kind === "video") return <VideoRow a={a} action={action} showClass={showClass} />;
  if (a.kind === "handin") return <HandInRow a={a} action={action} showClass={showClass} />;
  if (a.kind === "lab") return <LabRow a={a} action={action} showClass={showClass} />;
  if (a.kind === "test") return <TestRow a={a} action={action} showClass={showClass} />;
  const pct = Math.round(a.currentPct);
  return (
    <li className="relative flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 hover:bg-slate-50" data-testid="student-assignment">
      <KindLabel />
      <div className="min-w-0 flex-1 basis-48">
        <Link href={action.page} className={ROW_LINK}>
          {a.title}
        </Link>
        <p className="mt-0.5 truncate text-sm text-slate-500">
          {[showClass ? a.className : null, a.mode === "graded" ? "Graded" : null].filter(Boolean).join(" · ")}
          {a.dueAt && (
            <>
              {showClass || a.mode === "graded" ? " · " : ""}due <LocalTime value={a.dueAt} monthDay />
            </>
          )}
        </p>
        {a.state === "open" && <FullScreenNote required={a.fullScreen} className="mt-0.5" />}
      </div>
      <SubmitCell by={a.submitBy} />
      <div className="flex w-28 lg:w-24 items-center gap-2">
        <div className="flex-1">
          <ProgressBar value={pct} label={`${a.title}: ${pct}%, ${skillsLine(a)}`} />
        </div>
        {pct > 0 && <span className="text-xs text-slate-600 tabular-nums" data-testid="practice-pct">{pct}%</span>}
      </div>
      <span className="w-36 lg:w-32 text-sm text-slate-600 tabular-nums" data-testid="practice-progress">
        {a.state === "open" && statusWord(a) === "Not started" ? "Not started" : skillsLine(a)}
      </span>
      {a.state === "done" ? (
        <span className="relative z-10 w-24 text-right lg:w-32 text-sm font-medium text-accent-700">
          Done{a.mode === "graded" && a.gradePct !== null ? ` · ${Math.round(a.gradePct)}%` : ""}
        </span>
      ) : a.state === "past_due" ? (
        <span className="relative z-10 w-24 text-right lg:w-32 text-sm font-medium text-amber-700" data-testid="status-word">
          {statusWord(a)}
        </span>
      ) : (
        <StartIfAble required={a.fullScreen}>
          <Link href={action.href} className="relative z-10 w-24 text-right lg:w-32 text-sm font-semibold text-brand-700 underline underline-offset-2">
            {action.label} &rarr;
          </Link>
        </StartIfAble>
      )}
      <LinkedResources a={a} />
    </li>
  );
}

/** Work their teacher excused them from: nothing to do, and it doesn't count. */
function ExcusedRow({ a, href, showClass }: { a: StudentAssignment; href: string; showClass: boolean }) {
  return (
    <li className="relative flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 hover:bg-slate-50" data-testid="student-assignment" data-kind={a.kind} data-excused="">
      <KindLabel kind={isLesson(a.lab?.labId) ? "lesson" : a.kind} testKind={a.test?.kind} />
      <div className="min-w-0 flex-1 basis-48">
        <Link href={href} className={ROW_LINK}>
          {a.title}
        </Link>
        {showClass && <p className="mt-0.5 truncate text-sm text-slate-500">{a.className}</p>}
      </div>
      <span className="text-sm text-slate-600">Doesn&rsquo;t count toward your grade</span>
      <span className="min-w-24 text-right text-sm font-medium text-slate-700">Excused</span>
      <LinkedResources a={a} />
    </li>
  );
}

/** An assigned lab: no skills bar, its trial or best score instead. */
function LabRow({
  a,
  action,
  showClass,
}: {
  a: StudentAssignment;
  action: ReturnType<typeof assignmentAction>;
  showClass: boolean;
}) {
  const lab = a.lab!;
  const shown = myLabAction(lab);
  return (
    <li className="relative flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 hover:bg-slate-50" data-testid="student-assignment" data-kind="lab">
      <KindLabel kind={isLesson(lab.labId) ? "lesson" : "lab"} />
      <div className="min-w-0 flex-1 basis-48">
        <Link href={action.page} className={ROW_LINK}>
          {a.title}
        </Link>
        <p className="mt-0.5 truncate text-sm text-slate-500">
          {[showClass ? a.className : null, a.mode === "graded" ? (lab.completion ? (isLesson(lab.labId) ? "Full points for finishing" : "Graded on completion") : "Graded") : null].filter(Boolean).join(" · ")}
          {a.dueAt && (
            <>
              {showClass || a.mode === "graded" ? " · " : ""}due <LocalTime value={a.dueAt} monthDay />
            </>
          )}
        </p>
      </div>
      <SubmitCell by={a.submitBy} />
      <span className="relative z-10 w-[17rem] max-w-full lg:w-60 text-sm text-slate-600 tabular-nums">{workLine(a)}</span>
      {shown.kind === "done" ? (
        <span className="relative z-10 min-w-24 text-right lg:w-32 text-sm font-medium text-accent-700">{shown.text}</span>
      ) : shown.kind === "past_due" ? (
        <span className="relative z-10 w-24 text-right lg:w-32 text-sm font-medium text-amber-700">{shown.text}</span>
      ) : (
        <Link href={action.href} className="relative z-10 w-24 text-right lg:w-32 text-sm font-semibold text-brand-700 underline underline-offset-2">
          {action.label} &rarr;
        </Link>
      )}
      <LinkedResources a={a} />
    </li>
  );
}

/** "45 minutes"; "Submitted · 85%" once released. */
function testLine(t: StudentTest) {
  if (t.anotherAttempt) return "You can take it again";
  if (t.status === "submitted") {
    return t.released && t.pointsEarned !== null && t.pointsPossible !== null
      ? `${Math.round(t.pointsEarned * 100) / 100} / ${Math.round(t.pointsPossible * 100) / 100} points`
      : "Submitted";
  }
  if (t.status === "closed") return "Not taken";
  if (t.status === "in_progress") return "In progress · the clock is running";
  return `${t.minutes} ${t.minutes === 1 ? "minute" : "minutes"}`;
}

/** A hand-in: its status, and Hand in / Finish handing in / Handed in. */
function HandInRow({ a, action, showClass }: { a: StudentAssignment; action: ReturnType<typeof assignmentAction>; showClass: boolean }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5" data-testid="student-assignment" data-kind="handin">
      <KindLabel kind="handin" />
      <div className="min-w-0 flex-1 basis-48">
        <Link href={action.page} className="block truncate font-medium text-slate-900 hover:text-brand-700">
          {a.title}
        </Link>
        <p className="mt-0.5 truncate text-sm text-slate-500">
          {showClass ? a.className : null}
          {a.dueAt && (
            <>
              {showClass ? " · " : ""}due <LocalTime value={a.dueAt} monthDay />
            </>
          )}
        </p>
      </div>
      <SubmitCell by={a.submitBy} />
      <span className="w-[17rem] max-w-full lg:w-60 text-sm text-slate-600 tabular-nums">{handInLine(a)}</span>
      {a.state === "done" ? (
        <Link href={action.page} className="min-w-24 text-right lg:w-32 text-sm font-medium text-accent-700 hover:text-accent-800">
          {a.handIn?.status === "handed_in" && !(a.submitBy === "class" && a.handIn.pageCount === null) ? "Handed in" : "Done"}
        </Link>
      ) : (
        <Link href={action.href} className="min-w-24 text-right lg:w-32 text-sm font-semibold text-brand-700 underline underline-offset-2">
          {a.state === "past_due" && takesFiles(a.submitBy) ? "Past due · hand in" : action.label} &rarr;
        </Link>
      )}
    </li>
  );
}

/** A unit video: its length and status, and Start / Keep watching / Watched. */
function VideoRow({ a, action, showClass }: { a: StudentAssignment; action: ReturnType<typeof assignmentAction>; showClass: boolean }) {
  return (
    <li className="relative flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 hover:bg-slate-50" data-testid="student-assignment" data-kind="video">
      <KindLabel kind="video" />
      <div className="min-w-0 flex-1 basis-48">
        <Link href={action.page} className={ROW_LINK}>
          {a.title}
        </Link>
        <p className="mt-0.5 truncate text-sm text-slate-500">
          {showClass ? a.className : null}
          {a.dueAt && (
            <>
              {showClass ? " · " : ""}due <LocalTime value={a.dueAt} monthDay />
            </>
          )}
        </p>
      </div>
      <SubmitCell by={a.submitBy} />
      <span className="relative z-10 w-[17rem] max-w-full lg:w-60 text-sm text-slate-600 tabular-nums">{videoLine(a)}</span>
      {a.state === "done" ? (
        <Link href={action.page} className="relative z-10 min-w-24 text-right lg:w-32 text-sm font-medium text-accent-700 hover:text-accent-800">
          {a.video?.excused && !a.video.finished ? "Excused" : a.video && a.video.questionsTotal > 0 ? "Finished" : "Watched"}
        </Link>
      ) : (
        <Link href={action.href} className="relative z-10 min-w-24 text-right lg:w-32 text-sm font-semibold text-brand-700 underline underline-offset-2">
          {a.state === "past_due" ? "Past due · watch" : action.label} &rarr;
        </Link>
      )}
      <LinkedResources a={a} />
    </li>
  );
}

/** A test in the student's period: Start, Resume, Submitted (the score once released), "Opens …" or "Closed". */
function TestRow({
  a,
  action,
  showClass,
}: {
  a: StudentAssignment;
  action: ReturnType<typeof assignmentAction>;
  showClass: boolean;
}) {
  const t = a.test!;
  return (
    <li className="relative flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 hover:bg-slate-50" data-testid="student-assignment" data-kind="test">
      <KindLabel kind="test" testKind={t.kind} />
      <div className="min-w-0 flex-1 basis-48">
        <Link href={action.page} className={ROW_LINK}>
          {a.title}
        </Link>
        <p className="mt-0.5 truncate text-sm text-slate-500">
          {[showClass ? a.className : null, a.mode === "graded" ? "Graded" : null].filter(Boolean).join(" · ")}
          {a.dueAt && (
            <>
              {showClass || a.mode === "graded" ? " · " : ""}
              {t.status === "closed" || t.past ? "closed" : "closes"} <LocalTime value={a.dueAt} />
            </>
          )}
        </p>
      </div>
      <SubmitCell by={a.submitBy} />
      <span className="relative z-10 w-[17rem] max-w-full lg:w-60 text-sm text-slate-600 tabular-nums">{testLine(t)}</span>
      {t.anotherAttempt ? (
        <Link href={action.href} className="relative z-10 min-w-24 text-right lg:w-32 text-sm font-semibold text-brand-700 underline underline-offset-2" data-testid="test-another-attempt">
          {action.label} &rarr;
        </Link>
      ) : t.status === "submitted" ? (
        <Link href={action.page} className="relative z-10 min-w-24 text-right lg:w-32 text-sm font-medium text-accent-700 hover:text-accent-800">
          {t.toTake?.opensAt ? (
            <>
              Attempt {t.toTake.attempt} opens <LocalTime value={t.toTake.opensAt} />
            </>
          ) : t.released && t.scorePercent !== null
            ? `Submitted · ${Math.round(t.scorePercent)}%${t.lateDeduction > 0 ? " (late)" : ""}`
            : "Submitted"}
        </Link>
      ) : t.status === "closed" ? (
        <span className="relative z-10 w-24 text-right lg:w-32 text-sm font-medium text-amber-700">Closed</span>
      ) : t.status === "upcoming" ? (
        <span className="relative z-10 min-w-24 text-right lg:w-32 text-sm text-slate-600">
          Opens <LocalTime value={t.opensAt} />
        </span>
      ) : (
        <Link href={action.href} className="relative z-10 w-24 text-right lg:w-32 text-sm font-semibold text-brand-700 underline underline-offset-2">
          {action.label} &rarr;
        </Link>
      )}
      <LinkedResources a={a} />
    </li>
  );
}

const CHIP_TONE = {
  proficient: "border-accent-200 bg-accent-50 text-accent-800",
  developing: "border-amber-200 bg-amber-50 text-amber-800",
  not_started: "border-itemline bg-white text-slate-600",
} as const;
const CHIP_MARK = { proficient: "✓", developing: "◐", not_started: "○" } as const;

/** A skill with its state as a mark and in words. */
export function SkillChip({ skill }: { skill: Pick<StudentSkill, "title" | "state"> }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${CHIP_TONE[skill.state]}`}
      data-testid="skill-chip"
    >
      <span aria-hidden="true">{CHIP_MARK[skill.state]}</span>
      {skill.title}
      <span className="font-normal">· {SKILL_STATE_WORDS[skill.state]}</span>
    </span>
  );
}
